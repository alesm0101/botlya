from django.urls import path

from . import views

app_name = "team"

urlpatterns = [
    path("members/", views.members_list, name="members-list"),
    path("members/<uuid:user_id>/", views.member_patch, name="member-patch"),
    path("members/<uuid:user_id>/delete/", views.member_delete, name="member-delete"),
    path("invites/", views.invites_list_create, name="invites"),
    path("invites/<uuid:invite_id>/", views.invite_revoke, name="invite-revoke"),
    path("invites/<uuid:invite_id>/resend/", views.invite_resend, name="invite-resend"),
    path("accept-invite/", views.accept_invite, name="accept-invite"),
    path("invite-continuation/", views.invite_continuation, name="invite-continuation"),
    path("pending-invite/2fa-setup/", views.pending_invite_2fa_setup, name="pending-invite-2fa-setup"),
    path("pending-invite/2fa-confirm/", views.pending_invite_2fa_confirm, name="pending-invite-2fa-confirm"),
]
