"""Connect ordinary Life photos to the shared modules used by Journey."""

import argparse
import json
import os
from pathlib import Path
from tempfile import NamedTemporaryFile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("extensions", type=Path)
parser.add_argument("--apply", action="store_true")
args = parser.parse_args()
package = args.extensions / "node_modules" / "coopani-world-life"
version = json.loads((package / "package.json").read_text(encoding="utf-8"))["version"]
if version not in {"2.1.6", "2.1.7"}:
    raise SystemExit(f"Life 2.1.6 or 2.1.7 is required, found {version}")
source = package / "src" / "prompt-modules.ts"
original = source.read_bytes()
text = original.decode("utf-8")
newline = "\r\n" if "\r\n" in text else "\n"
marker = "const shared = validateLifeModuleDocument("
if marker in text:
    raise SystemExit("Life is connected to the prompt center.")
old = "  resolveForModel(model: string): PromptModuleDocument | null {" + newline
if text.count(old) != 1:
    raise SystemExit("The Life module resolver differs from the supported version.")
lookup = """    try {
      const shared = validateLifeModuleDocument(JSON.parse(readFileSync(
        join(this.dataDir, 'journey-prompt-editor', 'prompt-modules.json'), 'utf8',
      )));
      if (shared.enabled && shared.strategy === 'modules' && (!shared.model || shared.model.toLowerCase() === model.toLowerCase())) {
        return shared;
      }
    } catch { /* Use the existing Life configuration if shared modules are unavailable. */ }
"""
updated = text.replace(old, old + lookup.replace("\n", newline), 1)
if not args.apply:
    raise SystemExit("Compatible. Pass --apply to connect Life.")

backup = args.extensions / "prompt-center-backup" / f"life-{version}-prompt-modules.ts"
backup.parent.mkdir(parents=True, exist_ok=True)
with backup.open("xb") as stream:
    stream.write(original)
with NamedTemporaryFile(dir=source.parent, delete=False) as stream:
    stream.write(updated.encode("utf-8"))
    temp = Path(stream.name)
try:
    os.replace(temp, source)
finally:
    temp.unlink(missing_ok=True)
print("Connected Life. Restart Coopanion Core to load the adapter.")
