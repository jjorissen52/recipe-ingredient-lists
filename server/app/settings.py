"""Settings. On boiwonder, each secret is a file and its env var holds the path."""

import os
import sys
from pathlib import Path

import dj_database_url

BASE_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = BASE_DIR.parent
TESTING = "pytest" in sys.modules
DEPLOYED = "PLATFORM_APP_NAME" in os.environ


def secret(name: str, default: str = "") -> str:
    value = os.environ.get(name, "")
    if value.startswith("/etc/secrets/"):
        path = Path(value)
        return path.read_text().strip() if path.exists() else default
    return value or default


SECRET_KEY = secret("RECIPES_SECRET_KEY", "" if DEPLOYED else "dev-secret-key")
if not SECRET_KEY:
    raise RuntimeError("RECIPES_SECRET_KEY is missing. Is secrets/manifest.yaml in the deploy?")
# Makes the first account. Does nothing once there is an owner.
OWNER_SETUP_TOKEN = secret("RECIPES_OWNER_SETUP_TOKEN")
DEBUG = not DEPLOYED
PUBLIC_URL = os.environ.get(
    "RECIPES_PUBLIC_URL", "https://recipes.mtb-crew.com" if DEPLOYED else "http://localhost:8000"
)
SITE_PATH = "/recipe-ingredient-lists"
PAGES_URL = "https://jjorissen52.github.io/recipe-ingredient-lists"
GITHUB_REPO = "jjorissen52/recipe-ingredient-lists"
# Built sites and books. Safe to lose: everything here is made again from the database.
DATA_DIR = Path(os.environ.get("RECIPES_DATA_DIR", BASE_DIR / ".data"))

ALLOWED_HOSTS = ["*"]
CSRF_TRUSTED_ORIGINS = [PUBLIC_URL]
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = DEPLOYED
SECURE_REFERRER_POLICY = "same-origin"

INSTALLED_APPS = [
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "core",
    "oauth2_provider",
]
AUTH_USER_MODEL = "core.User"
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]
ROOT_URLCONF = "app.urls"
TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ]
        },
    }
]
DATABASES = {
    "default": dj_database_url.parse(
        os.environ.get("DATABASE_URL") or f"sqlite:///{BASE_DIR / '.data' / 'dev.sqlite3'}"
    )
}
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 10}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]
LANGUAGE_CODE = "en-us"
TIME_ZONE = "America/Chicago"
USE_TZ = True
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
LOGIN_URL = "/accounts/login/"
LOGIN_REDIRECT_URL = "/accounts/"
LOGOUT_REDIRECT_URL = "/accounts/login/"
DATA_UPLOAD_MAX_MEMORY_SIZE = 30 * 1024 * 1024

# OAuth for chat apps, the same arrangement as MTB Status. Registering an app
# grants nothing: a household member still has to sign in and allow it, and
# every tool checks that person's own permissions.
MCP_SCOPES = {
    "recipes:read": "See recipes, suggestions and shopping lists",
    "recipes:write": "Suggest recipes as you and, if you're the owner, approve and publish them",
}
OAUTH2_PROVIDER = {
    "PKCE_REQUIRED": True,
    "COMPLIANT_BCP_RFC9700_PKCE_METHOD": True,
    "COMPLIANT_BCP_RFC9700_AUTHZ_RESPONSE_ISS": True,
    "SCOPES": MCP_SCOPES,
    "DEFAULT_SCOPES": ["recipes:read"],
    "ACCESS_TOKEN_EXPIRE_SECONDS": 60 * 60,
    "REFRESH_TOKEN_EXPIRE_SECONDS": 60 * 60 * 24 * 90,
    "ROTATE_REFRESH_TOKEN": True,
    "ALLOWED_REDIRECT_URI_SCHEMES": ["https", "http"],
    "OIDC_ISS_ENDPOINT": f"{PUBLIC_URL}/o",
    "DCR_ENABLED": True,
    "DCR_REGISTRATION_PERMISSION_CLASSES": ("oauth2_provider.dcr.AllowAllDCRPermission",),
    "CIMD_ENABLED": True,
    "OAUTH2_PROTECTED_RESOURCE_IDENTIFIER": f"{PUBLIC_URL}/mcp",
    "OAUTH2_PROTECTED_RESOURCE_AUTHORIZATION_SERVERS": [f"{PUBLIC_URL}/o"],
    "OAUTH2_PROTECTED_RESOURCE_NAME": "Recipes",
}

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {"console": {"class": "logging.StreamHandler"}},
    "root": {"handlers": ["console"], "level": "INFO"},
}

if TESTING:
    PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]  # real ones are slow on purpose
