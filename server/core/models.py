"""What the server remembers. The recipes themselves live in snapshots."""

import json

from django.contrib.auth.models import AbstractUser
from django.db import models


class OrderedJSON(models.TextField):
    """JSON kept exactly as written. Postgres's own JSON type shuffles a recipe's fields, which would clutter reviews."""

    def from_db_value(self, value, expression, connection):
        return None if value is None else json.loads(value)

    def to_python(self, value):
        return json.loads(value) if isinstance(value, str) else value

    def get_prep_value(self, value):
        return None if value is None else json.dumps(value, ensure_ascii=False)


class User(AbstractUser):
    """A household member. The owner decides what goes in the main list and what gets published."""

    is_owner = models.BooleanField(default=False)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["is_owner"], condition=models.Q(is_owner=True), name="one_owner"),
        ]


class Snapshot(models.Model):
    """Every state the main list has been in. The newest is the current one, and none are ever changed."""

    body = models.TextField()  # exact bytes: sha is of this, and the publish job checks it
    sha = models.CharField(max_length=64, db_index=True)
    note = models.CharField(max_length=300)
    created_by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)
    publish_requested_at = models.DateTimeField(null=True)

    class Meta:
        ordering = ["-id"]


class Photo(models.Model):
    sha = models.CharField(max_length=64, primary_key=True)
    webp = models.BinaryField()
    width = models.IntegerField()
    height = models.IntegerField()
    created_at = models.DateTimeField(auto_now_add=True)


class Suggestion(models.Model):
    class Kind(models.TextChoices):
        NEW = "new"
        CHANGE = "change"
        REMOVE = "remove"

    class Status(models.TextChoices):
        WAITING = "waiting"
        APPROVED = "approved"
        DECLINED = "declined"
        WITHDRAWN = "withdrawn"

    recipe_id = models.CharField(max_length=200)  # list/slug, as in the web address
    kind = models.CharField(max_length=10, choices=Kind)
    recipe = OrderedJSON(null=True)
    photo = models.ForeignKey(Photo, null=True, on_delete=models.PROTECT)
    book = OrderedJSON(default=dict)  # also / notes / leaveOut for its book pages
    after = models.CharField(max_length=200, blank=True)  # where it goes in the list and the book
    redirect_to = models.CharField(max_length=200, blank=True)  # removals: where the printed code goes
    note = models.CharField(max_length=300, blank=True)
    base = models.CharField(max_length=64, blank=True)  # the approved recipe it was written against
    status = models.CharField(max_length=10, choices=Status, default=Status.WAITING)
    created_by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL, related_name="suggestions")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(
                fields=["recipe_id"], condition=models.Q(status="waiting"), name="one_waiting_per_recipe"
            ),
        ]


class Invite(models.Model):
    """A one-time link: to join, or to set a new password when `user` is set."""

    digest = models.CharField(max_length=64, unique=True)
    user = models.ForeignKey(User, null=True, on_delete=models.CASCADE)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True)


class PhotoLink(models.Model):
    """Lets someone pick a photo on their phone, since chat apps can't pass one along."""

    digest = models.CharField(max_length=64, unique=True)
    recipe_id = models.CharField(max_length=200)
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True)


class Setting(models.Model):
    key = models.CharField(max_length=50, primary_key=True)
    value = models.TextField()


class Event(models.Model):
    """Who did what."""

    at = models.DateTimeField(auto_now_add=True)
    user = models.ForeignKey(User, null=True, on_delete=models.SET_NULL)
    action = models.CharField(max_length=30)
    target = models.CharField(max_length=200, blank=True)
    detail = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ["-id"]


class Passkey(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="passkeys")
    credential_id = models.BinaryField(max_length=1024, unique=True)
    public_key = models.BinaryField()
    uses = models.BigIntegerField(default=0)  # stays 0 for synced passkeys
    name = models.CharField(max_length=40)
    created_at = models.DateTimeField(auto_now_add=True)
    last_used = models.DateTimeField(null=True)

    class Meta:
        ordering = ["id"]
