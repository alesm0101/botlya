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

## 2. Ideal Structure in Django

Stack: **Django + Django REST Framework + PostgreSQL**

### Project Structure

```
core/              → general configuration
accounts/          → users, roles
tenants/           → clients (companies)
billing/           → subscriptions and plans
catalog/           → products and categories
blog/              → posts and news
api/               → REST endpoints
```

### Multi-Tenant Model

**Tenant (Client)**

- id
- name
- plan
- created_at
- active

**User**

- belongs to Tenant
- role (admin, editor, viewer)

All main models include:

```python
tenant = models.ForeignKey(Tenant, on_delete=models.CASCADE)
```

Every request is automatically filtered by tenant.

---

## 3. Smart API by Content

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

## 4. Business Model

### Plan Starter

- 50 products
- 1 admin user
- Basic blog
- 5,000 API requests

### Plan Pro

- 500 products
- 5 users
- 50k API requests

### Plan Business

- Unlimited
- Advanced API key
- Webhooks
- Custom domain

> **Note:** Calendar module is NOT included initially.
