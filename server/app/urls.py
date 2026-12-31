from django.contrib.auth import views as auth_views
from django.urls import include, path, re_path
from oauth2_provider.urls import metadata_urlpatterns

from core import views

urlpatterns = [
    path("api/health", views.health),
    path("o/", include("oauth2_provider.urls", namespace="oauth2_provider")),
    path("", include((metadata_urlpatterns, "oauth2_provider"), namespace="oauth2_metadata")),
    path("accounts/", views.account, name="account"),
    path("accounts/login/", views.SignInView.as_view(), name="login"),
    path("accounts/logout/", auth_views.LogoutView.as_view(), name="logout"),
    path("accounts/join/<str:token>/", views.join, name="join"),
    path("accounts/apps/<int:pk>/disconnect/", views.disconnect_app, name="disconnect_app"),
    path("accounts/passkeys/sign-in/options/", views.passkey_sign_in_options),
    path("accounts/passkeys/sign-in/", views.passkey_sign_in),
    path("accounts/passkeys/add/options/", views.passkey_add_options),
    path("accounts/passkeys/add/", views.passkey_add),
    path("accounts/passkeys/<int:pk>/remove/", views.passkey_remove, name="passkey_remove"),
    path("photo/<str:token>/", views.photo_page, name="photo"),
    re_path(r"^published/(?P<sha>[0-9a-f]{64})\.json$", views.published_snapshot),
    re_path(r"^published/photos/(?P<sha>[0-9a-f]{64})\.webp$", views.published_photo),
    re_path(r"^files/book/(?P<token>[0-9a-f]{40})\.pdf$", views.book_pdf),
]
