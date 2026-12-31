"""The few pages people need: joining, signing in, connecting GitHub, and sending a photo."""

import json
import re
from collections.abc import Callable
from typing import Any
from urllib.parse import parse_qs, urlsplit

from django import forms
from django.conf import settings
from django.contrib.auth import login
from django.contrib.auth.decorators import login_required
from django.contrib.auth.forms import AuthenticationForm
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.views import LoginView
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.http import FileResponse, Http404, HttpRequest, HttpResponse, JsonResponse
from django.shortcuts import redirect, render
from django.utils import timezone
from django.utils.http import url_has_allowed_host_and_scheme
from django.views.decorators.http import require_POST
from oauth2_provider.models import get_access_token_model, get_application_model, get_refresh_token_model

from core.models import Photo, Snapshot, User
from core.services import builds, catalog, household, passkeys, photos, publish
from core.services.errors import RecipeError

TRIES, WINDOW = 10, 15 * 60


def health(request: HttpRequest) -> JsonResponse:
    return JsonResponse({"status": "ok"})


class LimitedAuthenticationForm(AuthenticationForm):
    """Slows down password guessing: ten wrong tries on a name, then a 15 minute wait."""

    def clean(self) -> dict[str, Any]:
        key = f"sign-in:{(self.cleaned_data.get('username') or '').lower()[:150]}"
        if cache.get(key, 0) >= TRIES:
            raise ValidationError("Too many tries. Wait 15 minutes and try again.")
        try:
            cleaned = super().clean()
        except ValidationError:
            cache.add(key, 0, WINDOW)
            cache.incr(key)
            raise ValidationError("Wrong name or password.") from None
        cache.delete(key)
        return cleaned


class SignInView(LoginView):
    authentication_form = LimitedAuthenticationForm

    def get_context_data(self, **kwargs: Any) -> dict[str, Any]:
        context = super().get_context_data(**kwargs)
        ids = parse_qs(urlsplit(self.get_redirect_url()).query).get("client_id", [""])
        app = get_application_model().objects.filter(client_id=ids[0]).first()
        return {**context, "client_name": app.name if app else ""}


def _passkey_step(request: HttpRequest, work: Callable[[dict[str, Any]], dict[str, Any]]) -> JsonResponse:
    try:
        sent = json.loads(request.body or b"{}")
        if not isinstance(sent, dict):
            raise ValueError
        return JsonResponse(work(sent))
    except ValueError:
        return JsonResponse({"problem": "That didn't come through. Try again."}, status=400)
    except RecipeError as e:
        return JsonResponse({"problem": str(e)}, status=400)


@require_POST
def passkey_sign_in_options(request: HttpRequest) -> JsonResponse:
    return _passkey_step(request, lambda sent: passkeys.start_sign_in(request.session))


@require_POST
def passkey_sign_in(request: HttpRequest) -> JsonResponse:
    def work(sent: dict[str, Any]) -> dict[str, Any]:
        user = passkeys.sign_in(request.session, sent.get("credential") or {})
        login(request, user, backend="django.contrib.auth.backends.ModelBackend")
        go = str(sent.get("next") or "")
        safe = url_has_allowed_host_and_scheme(go, {request.get_host()}, require_https=request.is_secure())
        return {"go": go if safe else settings.LOGIN_REDIRECT_URL}

    return _passkey_step(request, work)


@require_POST
@login_required
def passkey_add_options(request: HttpRequest) -> JsonResponse:
    return _passkey_step(request, lambda sent: passkeys.start_adding(request.user, request.session))


@require_POST
@login_required
def passkey_add(request: HttpRequest) -> JsonResponse:
    device = passkeys.device_name(request.headers.get("User-Agent", ""))
    return _passkey_step(
        request,
        lambda sent: {"name": passkeys.add(request.user, request.session, sent.get("credential") or {}, device).name},
    )


@require_POST
@login_required
def passkey_remove(request: HttpRequest, pk: int) -> HttpResponse:
    if request.user.passkeys.filter(pk=pk).delete()[0]:
        catalog.log(request.user, "removed passkey")
    return redirect("account")


class JoinForm(forms.Form):
    username = forms.RegexField(
        r"^[A-Za-z0-9 _.-]{1,40}$", label="Your name", error_messages={"invalid": "Use letters, numbers and spaces."}
    )
    password = forms.CharField(widget=forms.PasswordInput, label="Password")

    def __init__(self, *args: Any, member: User | None = None, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self.member = member
        if member:
            del self.fields["username"]

    def clean_username(self) -> str:
        name = re.sub(r"\s+", " ", self.cleaned_data["username"]).strip()
        if not name or User.objects.filter(username__iexact=name).exists():
            raise ValidationError("That name is taken.")
        return name

    def clean_password(self) -> str:
        validate_password(
            self.cleaned_data["password"], self.member or User(username=self.cleaned_data.get("username", ""))
        )
        return self.cleaned_data["password"]


def join(request: HttpRequest, token: str) -> HttpResponse:
    kind, invite = household.find_invite(token)
    if not kind:
        return render(
            request,
            "message.html",
            {"title": "This link doesn't work", "text": "It was already used or has expired. Ask for a new one."},
            status=404,
        )
    member = invite.user if invite else None
    form = JoinForm(request.POST or None, member=member)
    if request.method == "POST" and form.is_valid():
        try:
            user = household.redeem(token, form.cleaned_data.get("username", ""), form.cleaned_data["password"])
        except RecipeError as e:
            form.add_error(None, str(e))
        else:
            login(request, user)
            return redirect("account")
    return render(request, "join.html", {"form": form, "kind": kind, "member": member})


@login_required
def account(request: HttpRequest) -> HttpResponse:
    problem = ""
    if request.method == "POST" and "github_token" in request.POST:
        try:
            publish.save_token(request.user, request.POST["github_token"])
            return redirect("account")
        except RecipeError as e:
            problem = str(e)
    apps = (
        get_application_model().objects.filter(refreshtoken__user=request.user, refreshtoken__revoked=None).distinct()
    )
    context = {
        "apps": apps,
        "passkeys": request.user.passkeys.all(),
        "github": publish.connected(),
        "problem": problem,
        "mcp": f"{settings.PUBLIC_URL}/mcp",
        "repo": settings.GITHUB_REPO,
    }
    return render(request, "account.html", context)


@require_POST
@login_required
def disconnect_app(request: HttpRequest, pk: int) -> HttpResponse:
    get_refresh_token_model().objects.filter(user=request.user, application_id=pk).delete()
    get_access_token_model().objects.filter(user=request.user, application_id=pk).delete()
    return redirect("account")


def photo_page(request: HttpRequest, token: str) -> HttpResponse:
    if not (link := household.find_photo_link(token)):
        return render(
            request,
            "message.html",
            {"title": "This link doesn't work", "text": "It was already used or has expired. Ask for a new one."},
            status=404,
        )
    problem = ""
    if request.method == "POST":
        sent = request.FILES.get("photo")
        try:
            if not sent:
                raise RecipeError("Pick a photo first.")
            if sent.size > 25 * 1024 * 1024:
                raise RecipeError("That photo is over 25 MB.")
            catalog.set_photo(link.user, link.recipe_id, photos.store(sent.read()))
        except RecipeError as e:
            problem = str(e)
        else:
            link.used_at = timezone.now()
            link.save()
            builds.site.changed()
            return render(
                request,
                "message.html",
                {
                    "title": "Got it",
                    "text": "The photo is on the suggestion. It joins the main list once the owner approves it.",
                },
            )
    return render(request, "photo.html", {"link": link, "problem": problem})


def _forever(response: HttpResponse) -> HttpResponse:
    response["Cache-Control"] = "public, max-age=31536000, immutable"
    return response


def published_snapshot(request: HttpRequest, sha: str) -> HttpResponse:
    """What the publish job downloads. Only versions the owner published are here."""
    found = Snapshot.objects.filter(sha=sha, publish_requested_at__isnull=False).first()
    if not found:
        raise Http404
    return _forever(HttpResponse(found.body.encode(), content_type="application/json"))


def published_photo(request: HttpRequest, sha: str) -> HttpResponse:
    if not (photo := Photo.objects.filter(sha=sha).first()):
        raise Http404
    return _forever(HttpResponse(bytes(photo.webp), content_type="image/webp"))


def book_pdf(request: HttpRequest, token: str) -> FileResponse:
    if not (path := builds.book_file(token)):
        raise Http404
    return FileResponse(path.open("rb"), content_type="application/pdf", filename="recipe-book.pdf")
