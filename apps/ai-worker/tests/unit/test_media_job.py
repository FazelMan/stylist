import io

from PIL import Image

from ai_worker.media.job import Approval, MediaRecord, handle_media_process
from ai_worker.queue import Job

KEY = "shops/s1/media/m1/upload"


def jpeg(size: tuple[int, int]) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, (10, 120, 200)).save(buf, "JPEG")
    return buf.getvalue()


class FakeStorage:
    def __init__(self, objects: dict[str, bytes] | None = None, fail_put: bool = False) -> None:
        self.objects = dict(objects or {})
        self.fail_put = fail_put

    def get(self, key: str) -> bytes | None:
        return self.objects.get(key)

    def put(self, key: str, data: bytes, content_type: str) -> None:
        if self.fail_put:
            raise ConnectionError("storage down")
        self.objects[key] = data

    def delete(self, keys: list[str]) -> None:
        for k in keys:
            self.objects.pop(k, None)


class FakeRepo:
    def __init__(self, media: MediaRecord | None, still_there: bool = True) -> None:
        self.media = media
        self.still_there = still_there
        self.calls: list[tuple] = []

    def load(self, shop_id: str, media_id: str) -> MediaRecord | None:
        if self.media and (self.media.shop_id, self.media.id) == (shop_id, media_id):
            return self.media
        return None

    def approve(self, job: Job, media_id: str, approval: Approval) -> bool:
        self.calls.append(("approve", media_id, approval))
        return self.still_there

    def reject(self, job: Job, media_id: str, code: str) -> None:
        self.calls.append(("reject", media_id, code))

    def retry_or_fail(self, job: Job, media_id: str, code: str) -> None:
        self.calls.append(("retry", media_id, code))

    def finish(self, job: Job) -> None:
        self.calls.append(("finish",))


def job(input: dict | None = None, shop: str = "s1") -> Job:
    return Job("j1", shop, "MEDIA_PROCESS", input or {"mediaId": "m1"}, 1, 3)


MEDIA = MediaRecord("m1", "s1", "PENDING", KEY)


def test_approves_and_stores_original_and_copies_next_to_the_upload() -> None:
    storage = FakeStorage({KEY: jpeg((1000, 1250))})
    repo = FakeRepo(MEDIA)
    assert handle_media_process(job(), repo, storage) == "approved"
    assert sorted(storage.objects) == [
        "shops/s1/media/m1/original.jpg",
        "shops/s1/media/m1/w1200.webp",
        "shops/s1/media/m1/w400.webp",
    ]
    (call,) = repo.calls
    assert call[0] == "approve"
    approval: Approval = call[2]
    assert (approval.storage_key, approval.width, approval.height) == (
        "shops/s1/media/m1/original.jpg",
        1000,
        1250,
    )
    assert len(approval.output_keys) == 3


def test_a_bad_file_is_rejected_with_its_code_and_the_upload_removed() -> None:
    storage = FakeStorage({KEY: jpeg((300, 300))})
    repo = FakeRepo(MEDIA)
    assert handle_media_process(job(), repo, storage) == "IMAGE_TOO_SMALL"
    assert repo.calls == [("reject", "m1", "IMAGE_TOO_SMALL")]
    assert storage.objects == {}


def test_storage_failure_is_retried() -> None:
    storage = FakeStorage({KEY: jpeg((800, 800))}, fail_put=True)
    repo = FakeRepo(MEDIA)
    assert handle_media_process(job(), repo, storage) == "retry"
    assert repo.calls == [("retry", "m1", "IMAGE_PROCESSING_FAILED")]


def test_media_of_another_shop_is_never_touched() -> None:
    storage = FakeStorage({KEY: jpeg((800, 800))})
    repo = FakeRepo(MEDIA)
    assert handle_media_process(job(shop="s2"), repo, storage) == "nothing-to-do"
    assert repo.calls == [("finish",)]
    assert list(storage.objects) == [KEY]


def test_image_deleted_while_processing_leaves_no_files() -> None:
    storage = FakeStorage({KEY: jpeg((800, 800))})
    repo = FakeRepo(MEDIA, still_there=False)
    assert handle_media_process(job(), repo, storage) == "deleted-meanwhile"
    assert storage.objects == {}


def test_invalid_input_fails_the_job() -> None:
    repo = FakeRepo(MEDIA)
    assert handle_media_process(job({"media": "x"}), repo, FakeStorage()) == "invalid-input"
    assert repo.calls == [("reject", "", "IMAGE_PROCESSING_FAILED")]
