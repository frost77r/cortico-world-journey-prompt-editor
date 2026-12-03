import os
from pathlib import Path
from shutil import copyfile, copytree
import subprocess
from tempfile import TemporaryDirectory

editor = Path(__file__).resolve().parent.parent
coopanion_root = os.environ.get("COOPANION_ROOT", "")
coopanion = Path(coopanion_root) if coopanion_root else editor.parent / "Coopanion"
journey = Path(os.environ.get(
    "JOURNEY_SOURCE", coopanion / "data/extensions/node_modules/coopani-world-journey",
)).resolve()
hooks = Path(os.environ.get(
    "CORTICO_RESOLVER", coopanion / "resources/app/build/cortico/src/extensions/runtime.ts",
)).resolve()
if not (journey / "src/world-photo.ts").is_file() or not hooks.is_file():
    raise SystemExit("Please set JOURNEY_SOURCE and CORTICO_RESOLVER to valid source paths.")
if (journey / "src/prompt-module-runtime.ts").exists():
    raise SystemExit("JOURNEY_SOURCE must be an unpatched Journey 2.14.0 source tree.")
patch = editor / "patches/journey-2.14.0-prompt-modules.patch"

with TemporaryDirectory(prefix="journey-module-test-", dir=editor.parent) as directory:
    stage = Path(directory)
    for folder in ("src", "data"):
        copytree(journey / folder, stage / folder)
    copyfile(journey / "package.json", stage / "package.json")
    for arguments in (["--check"], []):
        subprocess.run(["git", "apply", *arguments, str(patch)], cwd=stage, check=True)
    for name in ("prompt-module-runtime.ts", "world-photo.ts", "world-webui.ts"):
        subprocess.run(["node", "--check", str(stage / "src" / name)], check=True)

    # The request fixtures intercept fetch before any network connection or charge.
    env = dict(os.environ, JOURNEY_MODULE_TEST_STAGE=str(stage))
    subprocess.run([
        "node", "--experimental-transform-types", "--import", hooks.as_uri(), "--test",
        str(editor / "tests/journey-integration.test.mjs"),
    ], cwd=editor, env=env, check=True)
