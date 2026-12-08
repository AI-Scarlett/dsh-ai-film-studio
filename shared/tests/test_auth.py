import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from film_studio.auth import check_bearer, resolve_secret
from film_studio.errors import FilmError


def test_resolve_secret_prefers_environment():
    assert resolve_secret("FILM_TOKEN", {"FILM_TOKEN": "abc"}) == "abc"


def test_resolve_secret_reads_token_file(tmp_path):
    token_file = tmp_path / "token"
    token_file.write_text("from-file\n", encoding="utf-8")
    environ = {"FILM_TOKEN_FILE": str(token_file)}
    assert resolve_secret("FILM_TOKEN", environ) == "from-file"


def test_resolve_secret_missing_file_fails_closed(tmp_path):
    environ = {"FILM_TOKEN_FILE": str(tmp_path / "absent")}
    with pytest.raises(FilmError) as captured:
        resolve_secret("FILM_TOKEN", environ)
    assert captured.value.code == "auth_unreadable"


def test_check_bearer_accepts_matching_token():
    result = check_bearer({"authorization": "Bearer s3cret"}, token_env="FILM_TOKEN", environ={"FILM_TOKEN": "s3cret"})
    assert result == {"mode": "bearer"}


def test_check_bearer_rejects_wrong_token():
    with pytest.raises(FilmError) as captured:
        check_bearer({"authorization": "Bearer nope"}, token_env="FILM_TOKEN", environ={"FILM_TOKEN": "s3cret"})
    assert captured.value.status_code == 401
    assert captured.value.code == "unauthorized"


def test_check_bearer_fails_closed_without_token():
    with pytest.raises(FilmError) as captured:
        check_bearer({"authorization": "Bearer anything"}, token_env="FILM_TOKEN", environ={})
    assert captured.value.status_code == 503
    assert captured.value.code == "auth_unconfigured"


def test_check_bearer_allows_explicit_insecure_local_mode():
    result = check_bearer({}, token_env="FILM_TOKEN", environ={"FILM_STUDIO_ALLOW_INSECURE_LOCAL": "1"})
    assert result == {"mode": "insecure_local"}


def test_check_bearer_is_case_insensitive_on_scheme_and_header():
    environ = {"FILM_TOKEN": "s3cret"}
    assert check_bearer({"Authorization": "bearer s3cret"}, token_env="FILM_TOKEN", environ=environ)["mode"] == "bearer"
