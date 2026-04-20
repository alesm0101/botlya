import json
import os
import urllib.error
import urllib.parse
import urllib.request

DEEPL_ENDPOINT = "https://api-free.deepl.com/v2/translate"
DEEPL_MAX_TEXTS_PER_REQUEST = 50
DEEPL_TIMEOUT_SECONDS = 30


class TranslationError(Exception):
    """Raised when the translation provider fails for any reason."""


PAGE_BLOCK_TRANSLATABLE = {
    "text": ["body"],
    "image": ["caption", "alt"],
    "hero": ["title", "body", "cta_label"],
    "gallery": ["caption"],
    "highlights": ["items[].title", "items[].description"],
    "faq": ["items[].question", "items[].answer"],
    "testimonials": ["items[].text", "items[].author"],
    "cta": ["title", "body", "cta_label"],
    # Dynamic blocks pull their content from a Service at render time, so they
    # have no translatable text in their content dict.
    "booking": [],
    "service_list": [],
    "service_detail": [],
}


def translate_batch(strings, source_locale, target_locale):
    """Translate a list of strings via DeepL, preserving order.

    Empty/whitespace-only strings are returned unchanged without hitting the API.
    """
    if not strings:
        return []

    indexes_to_translate = [i for i, s in enumerate(strings) if s and s.strip()]
    if not indexes_to_translate:
        return list(strings)

    api_key = os.environ.get("DEEPL_API_KEY", "").strip()
    if not api_key:
        raise TranslationError("DEEPL_API_KEY is not configured")

    texts_to_translate = [strings[i] for i in indexes_to_translate]
    translated = []
    for chunk_start in range(0, len(texts_to_translate), DEEPL_MAX_TEXTS_PER_REQUEST):
        chunk = texts_to_translate[chunk_start:chunk_start + DEEPL_MAX_TEXTS_PER_REQUEST]
        translated.extend(_call_deepl(chunk, api_key, source_locale, target_locale))

    if len(translated) != len(texts_to_translate):
        raise TranslationError(
            f"Translation length mismatch: expected {len(texts_to_translate)}, got {len(translated)}"
        )

    result = list(strings)
    for i, translated_text in zip(indexes_to_translate, translated):
        result[i] = translated_text
    return result


def _call_deepl(texts, api_key, source_locale, target_locale):
    params = [("auth_key", api_key), ("target_lang", target_locale.upper())]
    if source_locale:
        params.append(("source_lang", source_locale.upper()))
    for text in texts:
        params.append(("text", text))

    data = urllib.parse.urlencode(params).encode("utf-8")
    request = urllib.request.Request(
        DEEPL_ENDPOINT,
        data=data,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    try:
        with urllib.request.urlopen(request, timeout=DEEPL_TIMEOUT_SECONDS) as response:
            body = response.read().decode("utf-8")
    except urllib.error.HTTPError as e:
        raise TranslationError(f"DeepL HTTP {e.code}: {e.reason}") from e
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise TranslationError(f"DeepL request failed: {e}") from e

    try:
        payload = json.loads(body)
    except json.JSONDecodeError as e:
        raise TranslationError(f"DeepL returned invalid JSON: {e}") from e

    translations = payload.get("translations")
    if not isinstance(translations, list) or len(translations) != len(texts):
        raise TranslationError("DeepL returned an unexpected payload shape")

    return [t.get("text", "") for t in translations]


def collect_translatable_block_strings(block_type, content, key_map):
    """Return the list of translatable strings for a single block, in a stable order.

    `key_map` is a {block_type: [key_path, ...]} dict like PAGE_BLOCK_TRANSLATABLE.
    Key paths support `items[].field` to iterate over a list of dicts.
    """
    paths = key_map.get(block_type, [])
    strings = []
    for path in paths:
        if "[]" in path:
            list_key, _, item_key = path.partition("[].")
            items = content.get(list_key) or []
            if isinstance(items, list):
                for item in items:
                    if isinstance(item, dict):
                        strings.append(item.get(item_key, "") or "")
                    else:
                        strings.append("")
        else:
            strings.append(content.get(path, "") or "")
    return strings


def apply_translated_block_strings(block_type, content, key_map, translated_strings):
    """Write translated strings back into a cloned block content dict.

    Consumes `translated_strings` in the same order `collect_translatable_block_strings` produced.
    Returns the updated content dict and the number of strings consumed.
    """
    paths = key_map.get(block_type, [])
    new_content = json.loads(json.dumps(content)) if content else {}
    cursor = 0
    for path in paths:
        if "[]" in path:
            list_key, _, item_key = path.partition("[].")
            items = new_content.get(list_key) or []
            if isinstance(items, list):
                for item in items:
                    if isinstance(item, dict):
                        if cursor < len(translated_strings):
                            item[item_key] = translated_strings[cursor]
                    cursor += 1
            new_content[list_key] = items
        else:
            if cursor < len(translated_strings):
                new_content[path] = translated_strings[cursor]
            cursor += 1
    return new_content, cursor
