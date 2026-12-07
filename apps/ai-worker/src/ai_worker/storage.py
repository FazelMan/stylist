"""Object storage (S3-compatible; MinIO in development)."""

from typing import Protocol

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from ai_worker.settings import Settings


class Storage(Protocol):
    def get(self, key: str) -> bytes | None: ...
    def put(self, key: str, data: bytes, content_type: str) -> None: ...
    def delete(self, keys: list[str]) -> None: ...
    def put_public(self, key: str, data: bytes, content_type: str) -> None:
        """Writes to public-media (published product images only, docs/04 §3)."""
        ...

    def delete_public(self, keys: list[str]) -> None: ...


class S3Storage:
    def __init__(self, settings: Settings, bucket: str | None = None) -> None:
        # `bucket` overrides the private bucket (the shopper bucket, M1.9).
        self._bucket = bucket or settings.s3_bucket_private
        self._public_bucket = settings.s3_bucket_public
        self._s3 = boto3.client(
            "s3",
            endpoint_url=settings.s3_endpoint,
            region_name=settings.s3_region,
            aws_access_key_id=settings.s3_access_key,
            aws_secret_access_key=settings.s3_secret_key,
            config=Config(s3={"addressing_style": "path"}, retries={"max_attempts": 3}),
        )

    def get(self, key: str) -> bytes | None:
        try:
            obj = self._s3.get_object(Bucket=self._bucket, Key=key)
        except ClientError as err:
            if err.response.get("Error", {}).get("Code") in ("NoSuchKey", "404"):
                return None
            raise
        return obj["Body"].read()

    def put(self, key: str, data: bytes, content_type: str) -> None:
        self._s3.put_object(Bucket=self._bucket, Key=key, Body=data, ContentType=content_type)

    def put_public(self, key: str, data: bytes, content_type: str) -> None:
        self._s3.put_object(
            Bucket=self._public_bucket,
            Key=key,
            Body=data,
            ContentType=content_type,
            CacheControl="public, max-age=31536000, immutable",
        )

    def delete_public(self, keys: list[str]) -> None:
        if keys:
            self._s3.delete_objects(
                Bucket=self._public_bucket,
                Delete={"Objects": [{"Key": k} for k in keys], "Quiet": True},
            )

    def delete(self, keys: list[str]) -> None:
        if keys:
            self._s3.delete_objects(
                Bucket=self._bucket,
                Delete={"Objects": [{"Key": k} for k in keys], "Quiet": True},
            )
