"""Custom DRF serializer fields shared across the API."""
from rest_framework import serializers


_MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB


class CappedImageField(serializers.ImageField):
    """ImageField that enforces a per-file size cap + single-file constraint
    BEFORE delegating to Pillow's image validation.

    Django spools every uploaded file to disk (or memory, depending on
    `FILE_UPLOAD_MAX_MEMORY_SIZE`) and the parent `ImageField.to_internal_value`
    invokes Pillow's `image_open` on the spooled stream. Without an early
    size check, an authenticated editor could ship a 2 GB image, have Django
    write it to disk, and only fail validation after the I/O is done.

    Bound directly to the field so EVERY serializer that uses this for an
    `image` upload field inherits the guard without remembering to add a
    `validate_image` method.
    """
    max_bytes = _MAX_IMAGE_UPLOAD_BYTES

    def to_internal_value(self, data):
        if data and getattr(data, "size", 0) > self.max_bytes:
            mb = self.max_bytes // (1024 * 1024)
            raise serializers.ValidationError(f"Image must be {mb} MB or smaller.")
        # request.FILES is a MultiValueDict — multiple files under the same
        # field name only surface the last one via .get(). The earlier files
        # were already spooled to disk. Reject the whole upload so attackers
        # can't amplify disk I/O 20x (DATA_UPLOAD_MAX_NUMBER_FILES) per req.
        request = self.context.get("request") if hasattr(self, "context") else None
        if request is not None and hasattr(request, "FILES"):
            files = request.FILES.getlist(self.field_name)
            if len(files) > 1:
                raise serializers.ValidationError(
                    "Only one image per upload is allowed.",
                )
        return super().to_internal_value(data)
