from decimal import Decimal

from django.contrib.admin.sites import AdminSite
from django.test import TestCase, RequestFactory

from accounts.models import User
from core.tests.factories import create_user_with_tenant
from products.admin import CategoryAdmin, ProductAdmin
from products.models import Category, CategoryTranslation, Product
from tenants.models import Tenant


class TenantAdminMixinTest(TestCase):
    def setUp(self):
        self.factory = RequestFactory()
        self.site = AdminSite()
        self.tenant_a = Tenant.objects.create(name="Tenant A")
        self.workspace_a = self.tenant_a.tenants_workspace_set.first()
        self.tenant_b = Tenant.objects.create(name="Tenant B")
        self.workspace_b = self.tenant_b.tenants_workspace_set.first()
        self.staff_user = User.objects.create_user(
            username="staff", password="test", is_staff=True
        )
        self.tenant_admin = create_user_with_tenant(
            tenant=self.tenant_a,
            username="tenant_admin", password="test",
            active_workspace=self.workspace_a,
            is_staff=True,
        )
        self.cat_a = Category.objects.create(workspace=self.workspace_a)
        CategoryTranslation.objects.create(
            category=self.cat_a, workspace=self.workspace_a, locale="es",
            slug="cat-a", name="Cat A",
        )
        self.cat_b = Category.objects.create(workspace=self.workspace_b)
        CategoryTranslation.objects.create(
            category=self.cat_b, workspace=self.workspace_b, locale="es",
            slug="cat-b", name="Cat B",
        )

    def _make_request(self, user):
        request = self.factory.get("/admin/")
        request.user = user
        return request

    def test_staff_without_tenant_sees_all(self):
        ma = CategoryAdmin(Category, self.site)
        request = self._make_request(self.staff_user)
        qs = ma.get_queryset(request)
        self.assertEqual(qs.count(), 2)

    def test_tenant_user_sees_only_own_data(self):
        ma = CategoryAdmin(Category, self.site)
        request = self._make_request(self.tenant_admin)
        qs = ma.get_queryset(request)
        self.assertEqual(qs.count(), 1)
        self.assertEqual(qs.first().workspace, self.workspace_a)

    def test_save_model_auto_sets_tenant(self):
        ma = CategoryAdmin(Category, self.site)
        request = self._make_request(self.tenant_admin)
        obj = Category()
        ma.save_model(request, obj, form=None, change=False)
        obj.refresh_from_db()
        self.assertEqual(obj.workspace, self.workspace_a)

    def test_save_model_does_not_override_existing_tenant(self):
        ma = CategoryAdmin(Category, self.site)
        request = self._make_request(self.tenant_admin)
        obj = Category(workspace=self.workspace_b)
        ma.save_model(request, obj, form=None, change=False)
        obj.refresh_from_db()
        self.assertEqual(obj.workspace, self.workspace_b)

    def test_staff_save_model_without_tenant_does_not_set(self):
        ma = CategoryAdmin(Category, self.site)
        request = self._make_request(self.staff_user)
        obj = Category(workspace=self.workspace_a)
        ma.save_model(request, obj, form=None, change=False)
        obj.refresh_from_db()
        self.assertEqual(obj.workspace, self.workspace_a)

    def test_formfield_for_foreignkey_filters_by_tenant(self):
        Product.objects.create(workspace=self.workspace_a, price=Decimal("10.00"))
        ma = ProductAdmin(Product, self.site)
        request = self._make_request(self.tenant_admin)
        db_field = Product._meta.get_field("category")
        formfield = ma.formfield_for_foreignkey(db_field, request)
        self.assertEqual(formfield.queryset.count(), 1)

    def test_formfield_staff_sees_all_fk_options(self):
        ma = ProductAdmin(Product, self.site)
        request = self._make_request(self.staff_user)
        db_field = Product._meta.get_field("category")
        formfield = ma.formfield_for_foreignkey(db_field, request)
        self.assertEqual(formfield.queryset.count(), 2)
