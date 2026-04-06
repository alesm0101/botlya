from axes.handlers.proxy import AxesProxyHandler
from django.contrib.auth import authenticate, login, logout
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.shortcuts import redirect
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response


def axes_lockout_response(request, credentials, *args, **kwargs):
    """Custom lockout response for django-axes."""
    return JsonResponse(
        {"detail": "Too many failed login attempts. Please try again in 30 minutes."},
        status=429,
    )


@api_view(["POST"])
@permission_classes([AllowAny])
def login_view(request):
    email = request.data.get("email", "").strip()
    password = request.data.get("password", "")

    if not email or not password:
        return Response(
            {"detail": "Email and password are required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    # Check if locked out before attempting authentication
    if AxesProxyHandler.is_locked(request, credentials={"username": email}):
        return Response(
            {"detail": "Too many failed login attempts. Please try again in 30 minutes."},
            status=429,
        )

    # authenticate() triggers axes tracking (failures, lockouts)
    user = authenticate(request, username=email, password=password)
    if user is None:
        return Response(
            {"detail": "Invalid email or password."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    login(request, user)
    remember = request.data.get("remember", False)
    if not remember:
        request.session.set_expiry(0)  # Expires when browser closes
    else:
        request.session.set_expiry(60 * 60 * 24 * 30)  # 30 days
    return Response({
        "id": user.id,
        "username": user.username,
        "email": user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "role": user.role,
        "tenant_id": user.tenant_id,
    })


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def logout_view(request):
    logout(request)
    return Response({"detail": "Logged out."})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def me_view(request):
    user = request.user
    return Response({
        "id": user.id,
        "username": user.username,
        "email": user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "role": user.role,
        "tenant_id": user.tenant_id,
    })


@api_view(["GET"])
@permission_classes([AllowAny])
def csrf_view(request):
    return Response({"csrfToken": get_token(request)})


@api_view(["GET"])
@permission_classes([AllowAny])
def google_login_view(request):
    """Redirects to Google OAuth flow via allauth."""
    return redirect("/accounts/google/login/")
