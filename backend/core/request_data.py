def request_body(request) -> dict:
    """`request.data` when it is a JSON object, else `{}`.

    Function views read fields with `.get()`; a JSON array or scalar body
    would otherwise raise AttributeError (500) instead of a normal 400.
    """
    data = request.data
    return data if hasattr(data, "get") and not isinstance(data, (list, str)) else {}
