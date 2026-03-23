from rest_framework.throttling import SimpleRateThrottle


class PlanRateThrottle(SimpleRateThrottle):
    """
    Throttles API requests based on the tenant's plan limit.
    Uses max_api_requests_per_month from the tenant's subscription plan.
    """

    scope = "plan"

    def get_cache_key(self, request, view):
        tenant = getattr(request, "tenant", None)
        if tenant is None:
            return None
        return f"throttle_plan_{tenant.id}"

    def get_rate(self):
        return None

    def allow_request(self, request, view):
        tenant = getattr(request, "tenant", None)
        if tenant is None:
            return True

        try:
            subscription = tenant.subscription
        except Exception:
            return True

        if not subscription.is_active:
            return True

        limit = subscription.plan.max_api_requests_per_month
        if limit == 0:
            return True

        self.rate = f"{limit}/month"
        self.num_requests, self.duration = self.parse_rate(self.rate)
        self.key = self.get_cache_key(request, view)
        self.history = self.cache.get(self.key, [])
        self.now = self.timer()

        while self.history and self.history[-1] <= self.now - self.duration:
            self.history.pop()

        if len(self.history) >= self.num_requests:
            return self.throttle_failure()

        return self.throttle_success()
