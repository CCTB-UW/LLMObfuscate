import html
import re
from pathlib import Path

from flask import Blueprint, request, send_from_directory, url_for

from CTFd.plugins.LuaUtils import extend_page, insert

OPPOSITE_PAIRS = (
    ("by column", "by row"),
    ("column", "row"),
    ("clockwise", "anticlockwise"),
    ("in order", "out of order"),
    ("ascending", "descending"),
    ("increasing", "decreasing"),
    ("greater than", "less than"),
    ("before", "after"),
    ("include", "exclude"),
    ("inside", "outside"),
    ("left", "right"),
    ("first", "last"),
    ("minimum", "maximum"),
    ("positive", "negative"),
    ("even", "odd"),
    ("true", "false"),
    ("high", "low"),
    ("with replacement", "without replacement"),
    ("normalized", "unnormalized"),
    ("correlated", "uncorrelated"),
    ("labeled", "unlabeled"),
)
WORD_OPPOSITES = {
    term: opposite
    for pair in OPPOSITE_PAIRS
    for term, opposite in (pair, pair[::-1])
}
WORD_OPPOSITES.update(
    {
        "collumn": "row",
        "by collumn": "by row",
        "counterclockwise": "clockwise",
        "counter-clockwise": "clockwise",
        "unormalized": "normalized",
        "normalised": "unnormalized",
        "unnormalised": "normalised",
        "labelled": "unlabelled",
        "unlabelled": "labelled",
    }
)
WORD_PATTERN = re.compile(
    r"(?<!\w)(?:"
    + "|".join(
        r"\s+".join(re.escape(word) for word in term.split())
        for term in sorted(WORD_OPPOSITES, key=len, reverse=True)
    )
    + r")(?!\w)",
    re.IGNORECASE,
)
MAX_COPY_SEGMENTS = 2048
MAX_COPY_TEXT_LENGTH = 100_000

inlineTranslation = Blueprint(
    "LLMObfuscate",
    __name__,
    template_folder="templates",
    static_folder="staticAssets",
)


def opposite_for(term):
    opposite = WORD_OPPOSITES[" ".join(term.casefold().split())]
    if term.isupper():
        return opposite.upper()
    if term[:1].isupper():
        return opposite.capitalize()
    return opposite


@inlineTranslation.route("/copy", methods=["POST"])
def transform_copy():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or not isinstance(payload.get("segments"), list):
        return {"success": False, "error": "Expected a segments list"}, 400

    segments = payload["segments"]
    if len(segments) > MAX_COPY_SEGMENTS:
        return {"success": False, "error": "Too many text segments"}, 413

    transformed = []
    total_length = 0
    for segment in segments:
        if (
            not isinstance(segment, dict)
            or not isinstance(segment.get("text"), str)
            or not isinstance(segment.get("linked"), bool)
        ):
            return {"success": False, "error": "Invalid text segment"}, 400

        text = segment["text"]
        total_length += len(text)
        if total_length > MAX_COPY_TEXT_LENGTH:
            return {"success": False, "error": "Copied text is too long"}, 413

        if segment["linked"]:
            transformed.append(text)
        else:
            transformed.append(
                WORD_PATTERN.sub(lambda match: opposite_for(match.group()), text)
            )

    return {"success": True, "text": "".join(transformed)}


@inlineTranslation.route("/copy-handler.js")
def copy_handler_script():
    return send_from_directory(
        Path(__file__).parent / "assets" / "js",
        "spliceCopyAction.js",
        mimetype="application/javascript",
    )


def load(app):
    app.register_blueprint(inlineTranslation, url_prefix="/llm-obfuscate")

    def copy_handler_markup(_element):
        script_url = html.escape(url_for("LLMObfuscate.copy_handler_script"), quote=True)
        endpoint = html.escape(url_for("LLMObfuscate.transform_copy"), quote=True)
        return f'<script src="{script_url}" data-copy-endpoint="{endpoint}"></script>'

    extend_page(
        app,
        "challenges.listing",
        [insert("append", "#challenge-window", copy_handler_markup)],
    )
