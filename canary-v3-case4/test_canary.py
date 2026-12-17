from pathlib import Path


def test_canary_file_content():
    txt = Path(__file__).resolve().parent.parent / "canary-v3-case4.txt"
    assert txt.read_text().strip() == "cloudrun-hardening-v3 Case 4 canary"
