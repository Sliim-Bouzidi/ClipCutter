import pytest

from clipper.timeparse import TimeError, format_time, parse_time


@pytest.mark.parametrize("raw,expected", [
    ("75", 75.0),
    ("75.5", 75.5),
    ("1:15", 75.0),
    ("01:15", 75.0),
    ("1:02:03", 3723.0),
    ("1:02:03.250", 3723.25),
    ("0:00", 0.0),
    ("1h2m3s", 3723.0),
    ("2m", 120.0),
    ("90s", 90.0),
    ("1h", 3600.0),
    (" 12:34 ", 754.0),
    (42, 42.0),
    (1.5, 1.5),
    ("03:02:17", 10937.0),
    ("‎03:02:17‎", 10937.0),   # LRM marks copied from RTL pages
    ("‏3:02:17", 10937.0),
    ("03：02：17", 10937.0),      # full-width colons
    ("٠٣:٠٢:١٧", 10937.0),  # Arabic-Indic digits
    ("1:02,5", 62.5),
    ("3;02;17", 10937.0),  # AZERTY: ";" next to ":"
    (" 1:15 ", 75.0),
])
def test_parse(raw, expected):
    assert parse_time(raw) == expected


@pytest.mark.parametrize("raw", ["", "abc", "1:60", "1:2:3:4", "-5", "1::2", "1.5:20", "5x", ":30",
                                 "1e5", "nan", "inf", -1, True, "9999999999"])
def test_rejects(raw):
    with pytest.raises(TimeError):
        parse_time(raw)


@pytest.mark.parametrize("seconds,text", [(75, "1:15"), (3723.25, "1:02:03.250"), (0, "0:00"), (59.5, "0:59.500")])
def test_format(seconds, text):
    assert format_time(seconds) == text
    assert parse_time(text) == seconds


def test_a_24_7_stream_clock_years_long_is_accepted():
    # Sen's 24/7 stream was at 16196:42:30 on 2026-11-30.
    assert parse_time("16196:42:30") == 16196 * 3600 + 42 * 60 + 30
    assert parse_time(58_299_152.4) == 58_299_152.4
