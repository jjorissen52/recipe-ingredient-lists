"""Checks the tokens django-oauth-toolkit issues, for the MCP SDK."""

from django.utils import timezone
from mcp.server.auth.provider import AccessToken, TokenVerifier
from oauth2_provider.models import get_access_token_model


class DotTokenVerifier(TokenVerifier):
    async def verify_token(self, token: str) -> AccessToken | None:
        row = await get_access_token_model().objects.select_related("application", "user").filter(token=token).afirst()
        if row is None or row.expires <= timezone.now() or row.user is None or not row.user.is_active:
            return None
        return AccessToken(
            token=token,
            client_id=row.application.client_id if row.application else "",
            scopes=row.scope.split(),
            expires_at=int(row.expires.timestamp()),
            resource=(row.resource[0] if row.resource else None),
            subject=str(row.user.pk),
        )
