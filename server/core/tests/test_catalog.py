import copy
import io
import json
import subprocess

import httpx
import pytest
from PIL import Image

from core.models import Snapshot, Suggestion, User
from core.services import builds, catalog, household, photos, publish
from core.services.errors import RecipeError

pytestmark = pytest.mark.django_db
BEANS = "one-pot-recipes/kali-mirch-beans"


@pytest.fixture
def owner():
    return User.objects.create_user(username="Owner", password="x", is_owner=True)


@pytest.fixture
def guest():
    return User.objects.create_user(username="Guest", password="x")


def beans(**changes):
    recipe = catalog.data_of(catalog.current())["recipes"][BEANS]
    return {**copy.deepcopy(recipe), **changes}


def approve(owner, s):
    return catalog.approve(owner, s.pk, catalog.review(s.pk)["code"])


def test_a_suggestion_changes_nothing_until_the_owner_approves(owner, guest):
    before = catalog.current()
    s = catalog.save(guest, beans(slug="new-beans", title="New Beans"))
    assert catalog.current() == before
    with pytest.raises(RecipeError, match="Only the owner"):
        catalog.approve(guest, s.pk, catalog.review(s.pk)["code"])
    data = catalog.data_of(approve(owner, s))
    new = "one-pot-recipes/new-beans"
    assert data["recipes"][new]["title"] == "New Beans"
    assert new in data["paths"]["pages"]
    # Last in its category, in the list and the book alike.
    curries = [i for i in data["order"] if data["recipes"][i]["group"] == "Curries"]
    assert curries[-1] == new
    assert [f"one-pot-recipes/{e['slug']}" for e in data["book"]["recipes"]] == data["order"]


def test_approval_is_only_for_what_was_reviewed(owner, guest):
    s = catalog.save(guest, beans(title="One"))
    code = catalog.review(s.pk)["code"]
    catalog.save(guest, beans(title="Two"))
    with pytest.raises(RecipeError, match="Review the suggestion again"):
        catalog.approve(owner, s.pk, code)
    with pytest.raises(RecipeError):
        catalog.approve(owner, s.pk, "")


def test_a_suggestion_written_on_an_older_recipe_has_to_be_redone(owner, guest):
    s = catalog.save(guest, beans(title="Theirs"))
    data = catalog.data_of(catalog.current())
    data["recipes"][BEANS]["title"] = "Changed meanwhile"
    catalog._store(data, owner, "other change")
    assert catalog.review(s.pk)["out_of_date"]
    with pytest.raises(RecipeError, match="changed after"):
        approve(owner, s)


def test_bad_recipes_are_not_saved(guest):
    with pytest.raises(RecipeError, match="servings"):
        catalog.save(guest, beans(servings=0))
    with pytest.raises(RecipeError):
        catalog.save(guest, {"list": "../x"})
    with pytest.raises(RecipeError):
        catalog.save(guest, beans(list="tools"))
    assert not Suggestion.objects.exists()


def test_edits_cannot_move_a_printed_address(guest):
    with pytest.raises(RecipeError, match="printed codes"):
        catalog.edit(guest, BEANS, [{"op": "replace", "path": "/slug", "value": "other"}])
    with pytest.raises(RecipeError, match="don't fit"):
        catalog.edit(guest, BEANS, [{"op": "replace", "path": "/nope/3", "value": 1}])
    s = catalog.edit(guest, "kali-mirch-beans", [{"op": "replace", "path": "/title", "value": "Pepper Beans"}])
    assert any("Pepper Beans" in line for line in catalog.review(s.pk)["changes"])


def test_only_the_author_or_owner_touches_a_suggestion(owner, guest):
    other = User.objects.create_user(username="Other", password="x")
    s = catalog.save(guest, beans(title="Theirs"))
    for attempt in (
        lambda: catalog.save(other, beans(title="Mine")),
        lambda: catalog.withdraw(other, s.pk),
        lambda: catalog.decline(guest, s.pk),
    ):
        with pytest.raises(RecipeError):
            attempt()
    catalog.decline(owner, s.pk)
    assert Suggestion.objects.get().status == "declined"


def test_a_removed_recipe_keeps_its_printed_code_working(owner):
    s = catalog.suggest_removal(owner, BEANS, "marry-me-tofu")
    data = catalog.data_of(approve(owner, s))
    assert BEANS not in data["recipes"] and BEANS not in data["order"]
    assert data["paths"]["redirects"][BEANS] == "one-pot-recipes/marry-me-tofu"
    assert data["paths"]["redirects"]["recipes/kali-mirch-beans"] == "one-pot-recipes/marry-me-tofu"
    with pytest.raises(RecipeError, match="old address"):
        catalog.save(owner, {**json.loads(Snapshot.objects.last().body)["recipes"][BEANS]})


def test_undo(owner):
    first = catalog.current()
    made = approve(owner, catalog.save(owner, beans(slug="new-beans", title="New Beans")))
    assert catalog.data_of(catalog.restore(owner, first.pk)) == catalog.data_of(first)
    back = catalog.restore(owner, made.pk)
    back.publish_requested_at = "2026-12-30T00:00Z"
    back.save()
    with pytest.raises(RecipeError, match="may be printed"):
        catalog.restore(owner, first.pk)


def test_ordering(owner, guest):
    ids = catalog.data_of(catalog.current())["order"]
    with pytest.raises(RecipeError, match="every recipe once"):
        catalog.set_book(owner, order=ids[1:])
    with pytest.raises(RecipeError):
        catalog.set_book(guest, order=ids[::-1])
    data = catalog.data_of(catalog.set_book(owner, order=ids[::-1]))
    assert data["order"] == ids[::-1]
    # Book page choices travel with their recipe.
    assert next(e for e in data["book"]["recipes"] if e["slug"] == "birria-ramen") and any(
        e.get("also") for e in data["book"]["recipes"]
    )


def test_photos_lose_their_location(guest):
    raw = io.BytesIO()
    exif = Image.Exif()
    exif[0x8825] = {1: "N", 2: (36.0, 1.0, 1.0)}
    exif[0x010F] = "PhoneMaker"
    Image.new("RGB", (1600, 1200), "red").save(raw, "JPEG", exif=exif)
    photo = photos.store(raw.getvalue())
    with Image.open(io.BytesIO(bytes(photo.webp))) as saved:
        assert saved.size == (720, 720) and not saved.getexif()
    assert b"PhoneMaker" not in bytes(photo.webp)
    with pytest.raises(RecipeError):
        photos.store(b"<svg/>")
    s = catalog.set_photo(guest, BEANS, photo)
    assert s.kind == "change" and catalog.review(s.pk)["new_photo"]


def test_invitations_work_once(owner, guest, settings):
    token = household.invite(owner).rstrip("/").split("/")[-1]
    assert not household.redeem(token, "Kid", "a long password").is_owner
    with pytest.raises(RecipeError):
        household.redeem(token, "Kid2", "a long password")
    with pytest.raises(RecipeError):
        household.invite(guest)
    settings.OWNER_SETUP_TOKEN = "setup"
    assert household.find_invite("setup")[0] == ""  # there's an owner already
    household.remove(owner, "Kid")
    assert not User.objects.get(username="Kid").is_active


NO = (403, "Resource not accessible by personal access token")
CAN_WRITE, CAN_START = (422, "Object does not exist"), (422, "No ref found for: permission-check-no-such-branch")


@pytest.mark.parametrize(
    ("write", "start", "message"),
    [
        (NO, CAN_START, None),
        (CAN_WRITE, CAN_START, "can change files"),
        (NO, NO, "can't start"),
        ((401, "Bad credentials"), (401, "Bad credentials"), "doesn't accept"),
        ((500, ""), CAN_START, "Couldn't tell"),
    ],
)
def test_only_a_token_that_cannot_commit_is_kept(owner, monkeypatch, write, start, message):
    def answer(request):
        # As GitHub does: an incomplete request is refused before the token's permissions are looked at.
        refs, sent = request.url.path.endswith("/git/refs"), json.loads(request.content)
        if not ({"ref", "sha"} if refs else {"ref"}) <= set(sent):
            return httpx.Response(422, json={"message": "Invalid request."})
        code, said = write if refs else start
        return httpx.Response(code, json={"message": said})

    real = httpx.Client
    monkeypatch.setattr(publish.httpx, "Client", lambda **kw: real(transport=httpx.MockTransport(answer), **kw))
    if message:
        with pytest.raises(RecipeError, match=message):
            publish.save_token(owner, "github_pat_abc")
        assert not publish.connected()
    else:
        publish.save_token(owner, "github_pat_abc")
        assert publish.token() == "github_pat_abc"
        assert "github_pat" not in publish.Setting.objects.get().value


def test_the_job_can_only_fetch_what_was_published(client, owner):
    now = catalog.current()
    assert client.get(f"/published/{now.sha}.json").status_code == 404
    now.publish_requested_at = "2026-12-30T00:00Z"
    now.save()
    body = client.get(f"/published/{now.sha}.json").content
    assert catalog.digest(body.decode()) == now.sha


def test_sign_in_slows_guessing(client, guest):
    for _ in range(10):
        client.post("/accounts/login/", {"username": "Guest", "password": "wrong"})
    page = client.post("/accounts/login/", {"username": "Guest", "password": "x"})
    assert b"Too many tries" in page.content


def test_a_recipe_keeps_its_field_order(guest):
    s = catalog.save(guest, dict(reversed(beans().items())))
    assert list(Suggestion.objects.get(pk=s.pk).recipe) == list(beans())[::-1]


def test_passkey_steps_refuse_nonsense(client, guest):
    post = lambda path, body="{}": client.post(f"/accounts/passkeys/{path}", body, content_type="application/json")  # noqa: E731
    assert post("add/options/").status_code == 302  # signed out
    assert post("sign-in/").status_code == 400  # no challenge asked for
    options = post("sign-in/options/").json()
    assert not options.get("allowCredentials")  # says nothing about who has an account
    for body in ("[]", "nope", '{"credential": {"id": "AAAA"}}', '{"credential": 5}'):
        assert post("sign-in/", body).status_code == 400
        post("sign-in/options/")
    client.force_login(guest)
    assert post("add/options/").json()["rp"]["id"] == "localhost"
    assert post("add/", '{"credential": {"id": "AAAA"}}').status_code == 400
    assert not guest.passkeys.exists()


def test_a_password_reset_clears_passkeys(owner, guest):
    guest.passkeys.create(credential_id=b"x", public_key=b"y", name="Lost phone")
    household.redeem(household.invite(owner, "Guest").rstrip("/").split("/")[-1], "", "a long password")
    assert not guest.passkeys.exists()


def test_every_page_opens_and_signing_out_lands_somewhere(client, owner):
    client.force_login(owner)
    link = household.photo_link(owner, BEANS).split("//")[1].split("/", 1)[1]
    join = household.invite(owner).split("//")[1].split("/", 1)[1]
    for path in ("accounts/", link, join, "accounts/login/"):
        assert client.get(f"/{path}").status_code == 200, path
    out = client.post("/accounts/logout/", follow=True)
    assert out.status_code == 200 and b"Use a passkey" in out.content


def test_a_saved_recipe_has_to_say_its_diet(guest):
    plain = beans(variants=[])
    with pytest.raises(RecipeError, match="say what it is"):
        catalog.save(guest, plain)
    with pytest.raises(RecipeError, match="look vegetarian"):
        catalog.save(guest, {**plain, "diet": "vegan"})
    assert catalog.save(guest, {**plain, "diet": "vegetarian"}).recipe["diet"] == "vegetarian"


def test_a_photo_for_an_approved_recipe_needs_nothing_else(guest):
    raw = io.BytesIO()
    Image.new("RGB", (800, 800), "green").save(raw, "PNG")
    s = catalog.set_photo(guest, "one-pot-recipes/schezwan-tofu", photos.store(raw.getvalue()))  # says no diet
    assert s.note == "New photo" and not catalog.review(s.pk)["changes"] and not catalog.review(s.pk)["out_of_date"]


@pytest.mark.parametrize(
    "url",
    ["http://example.com/a.jpg", "https://127.0.0.1/a", "https://localhost/a", "https://10.0.0.5/a", "https://169.254.169.254/x",
     "https://[::1]/a", "https://[::ffff:10.0.0.5]/a", "https://example.com:8443/a", "https://me@example.com/a", "file:///etc/passwd", ""],
)  # fmt: skip
def test_photos_are_never_fetched_from_this_network(url):
    with pytest.raises(RecipeError):
        photos.fetch(url)


def test_a_name_that_leads_home_is_refused(monkeypatch):
    monkeypatch.setattr(
        photos.socket,
        "getaddrinfo",
        lambda *a, **k: [(0, 0, 0, "", ("93.184.216.34", 443)), (0, 0, 0, "", ("192.168.1.4", 443))],
    )
    with pytest.raises(RecipeError, match="public web"):
        photos.fetch("https://sneaky.example/a.jpg")


def test_a_book_note_says_what_it_leaves_out(monkeypatch, settings, tmp_path):
    out = 'NOTE {"recipe":"r","method":"oven","missing":[{"steps":[4]}],"compare":[]}\n12.50pt r default left\n'
    done = lambda **kw: lambda *a, **k: subprocess.CompletedProcess(a, 0, **{"stdout": "", "stderr": "", **kw})  # noqa: E731
    recipe = beans()  # before subprocess is replaced, which reading the recipes uses too
    settings.DATA_DIR = tmp_path
    for folder in ("recipes/one-pot-recipes", "book/books"):
        (tmp_path / "work-check" / folder).mkdir(parents=True)
    monkeypatch.setattr(builds.subprocess, "run", done(stdout=out))
    pages = builds.fits_in_book(recipe, {})
    assert pages["fits"] and pages["notes_leave_out"] == [{"method": "oven", "left_out": [{"steps": [4]}]}]
    monkeypatch.setattr(builds.subprocess, "run", done(stderr="file.mjs:1\n  ^\n\nError: use steps 1 to 6\n    at x"))
    assert builds.fits_in_book(recipe, {}) == {"fits": False, "problem": "use steps 1 to 6"}
