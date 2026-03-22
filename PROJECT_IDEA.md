# Botlya - Project Idea

## 1. What You're Building

A **multi-tenant SaaS** "Backend as a Service for websites."

Each client gets:

- Their own space (Tenant)
- Their company
- Their users
- Their permissions
- Isolated data

---

## Main Modules

### Products (ecommerce-style)

- Categories
- Products
- Images
- Price
- Stock
- Status (active/inactive)

### Pages (block-based static content)

- Hierarchical page tree (unlimited nesting)
- Block-based content (text, image, hero, gallery, etc.)
- Each block has a type, JSON content, and optional image
- SEO metadata (meta_title, meta_description)
- Per-tenant page trees

### Blog / News

- Categories
- Posts
- Featured
- Latest
- Scheduled publishing

### Public API

- `/api/products/`
- `/api/posts/`
- `/api/news/latest/`

### SaaS System

- Monthly subscription
- Plans
- Limits per plan
- API keys
- Rate limiting

---

## Value Proposition

> "Ready-made backend infrastructure for your website — no backend coding required."

Clients only build the frontend. You provide:

- API
- Admin
- Security
- Hosting
- Scalability

---

## 2. Django Project Structure

Stack: **Django + Django REST Framework + PostgreSQL**

```
botlya/
├── core/             # Global config, middleware, utils
├── accounts/         # Users and roles
├── tenants/          # Client / company info
├── products/         # Products and categories
├── pages/            # Hierarchical static pages with blocks
├── blog/             # Posts, news
├── api/              # REST endpoints
├── billing/          # Plans, subscriptions, Stripe payments
├── static/
├── templates/
└── manage.py
```

---

## 3. Key Models

### Tenant (Client)

```python
class Tenant(models.Model):
    name = models.CharField(max_length=255)
    plan = models.CharField(max_length=50)
    created_at = models.DateTimeField(auto_now_add=True)
    active = models.BooleanField(default=True)
```

### User

```python
from django.contrib.auth.models import AbstractUser

class User(AbstractUser):
    tenant = models.ForeignKey(Tenant, on_delete=models.CASCADE)
    role = models.CharField(max_length=50, choices=[
        ('superadmin', 'Super Admin'),
        ('admin', 'Admin'),
        ('editor', 'Editor'),
        ('viewer', 'Viewer')
    ])
```

All main models include:

```python
tenant = models.ForeignKey(Tenant, on_delete=models.CASCADE)
```

Every request is automatically filtered by tenant.

### Products / Categories

```python
class Category(models.Model):
    tenant = models.ForeignKey(Tenant, on_delete=models.CASCADE)
    name = models.CharField(max_length=255)

class Product(models.Model):
    tenant = models.ForeignKey(Tenant, on_delete=models.CASCADE)
    category = models.ForeignKey(Category, on_delete=models.SET_NULL, null=True)
    name = models.CharField(max_length=255)
    price = models.DecimalField(max_digits=10, decimal_places=2)
    stock = models.IntegerField()
    description = models.TextField(blank=True)
    active = models.BooleanField(default=True)
```

### Blog / News

```python
class Post(models.Model):
    tenant = models.ForeignKey(Tenant, on_delete=models.CASCADE)
    title = models.CharField(max_length=255)
    content = models.TextField()
    category = models.ForeignKey(Category, on_delete=models.SET_NULL, null=True)
    published_at = models.DateTimeField(null=True, blank=True)
```

### APIKey (external access control)

```python
class APIKey(models.Model):
    tenant = models.ForeignKey(Tenant, on_delete=models.CASCADE)
    key = models.CharField(max_length=128, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    active = models.BooleanField(default=True)
```

---

## 4. REST API (Django REST Framework)

- `/api/products/` → Product listing and CRUD filtered by tenant
- `/api/pages/` → Page tree and blocks
- `/api/posts/` → Post listing and CRUD
- `/api/news/latest/` → Latest news

### Multi-tenant tips:

- Automatically filter by `request.user.tenant`
- Use role-based permissions (IsAdmin, IsEditor, etc.)
- Limit requests per plan using middleware or DRF throttle

---

## 5. Smart API by Content

Example — special endpoint:

```
/api/page/news/
```

Returns:

- Latest 5 posts
- Featured
- Categories
- Meta info

Implementation: custom ViewSets in DRF + dynamic Serializers.

---

## 6. Billing / Subscriptions

- Use Stripe: create plans, webhooks, and monthly billing
- Limit number of products, posts, and requests per plan
- Store active plan in `Tenant.plan`
- Validate in middleware if limit is exceeded

---

## 7. Business Model

### Starter Plan

- 50 products
- 1 admin user
- Basic blog
- 5,000 API requests

### Pro Plan

- 500 products
- 5 users
- 50k API requests

### Business Plan

- Unlimited
- Advanced API key
- Webhooks
- Custom domain

> **Note:** Calendar module is NOT included in this scope (see separate task).
