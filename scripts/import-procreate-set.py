"""Convert the supplied A214 Procreate set to local web presets using only stdlib.

The original archive is preserved. Missing bundled Procreate assets receive
explicitly labelled approximations, without downloading proprietary resources.
Usage: python scripts/import-procreate-set.py path/to/file.brushset
"""
import argparse
import hashlib
import io
import json
import plistlib
import re
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent.parent
DEST = ROOT / 'public' / 'brushes' / 'procreate-a214'
SHAPES = {
    'Brush-Calligraphy-1.png': ('calligraphy', 24),
    'Brush-Small-Point.png': ('round', 20),
    'Brush-Preset-Ink-Sponge.png': ('pencil', 14),
    'Brush-Preset-Mess.jpg': ('rough', 64),
    'Brush-Preset-Medium.png': ('round', 18),
    'Brush-Preset-Oval.png': ('oval', 24),
}


def unpack(data):
    archive = plistlib.loads(data)
    objects = archive['$objects']

    def resolve(value):
        if isinstance(value, plistlib.UID):
            return None if value.data == 0 else resolve(objects[value.data])
        if isinstance(value, dict):
            return {k: resolve(v) for k, v in value.items() if k != '$class'}
        if isinstance(value, list):
            return [resolve(v) for v in value]
        if isinstance(value, bytes):
            return {'hex': value.hex()}
        return value

    return resolve(archive['$top']['root'])


def curve(value):
    result = []
    for point in (value or {}).get('points', {}).get('NS.objects', []):
        numbers = re.findall(r'-?\d+(?:\.\d+)?', point)
        if len(numbers) == 2:
            result.append([float(n) for n in numbers])
    return sorted(result)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('brushset', type=Path)
    source = parser.parse_args().brushset.read_bytes()
    DEST.mkdir(parents=True, exist_ok=True)
    manifest = {'name': '', 'sourceSHA256': hashlib.sha256(source).hexdigest(), 'brushes': []}
    with ZipFile(io.BytesIO(source)) as archive:
        metadata = plistlib.loads(archive.read('brushset.plist'))
        manifest['name'] = metadata['name']
        for identifier in metadata['brushes']:
            # Only read known filenames. Never extract archive paths to disk.
            if not re.fullmatch(r'[A-Fa-f0-9-]{36}', identifier):
                raise ValueError('Unexpected brush identifier')
            params = unpack(archive.read(identifier + '/Brush.archive'))
            embedded = identifier + '/Shape.png' in archive.namelist()
            missing = params.get('bundledShapePath')
            fallback, size = (None, 36) if embedded else SHAPES[missing]
            tipfile = identifier + '-shape.png'
            if embedded:
                (DEST / tipfile).write_bytes(archive.read(identifier + '/Shape.png'))
                size = 70 if params['name'] == 'RAM Spike Brush' else 56 if 'Hatching' in params['name'] else 36
            brush = {
                'id': identifier, 'name': params['name'],
                'compatibility': 'original-tip' if embedded else 'approximate-tip',
                'missingShape': None if embedded else missing,
                'missingGrain': params.get('bundledGrainPath') if params.get('bundledGrainPath') != 'Brush-Preset-Blank.png' else None,
                'fallbackShape': None if embedded else fallback,
                'src': './public/brushes/procreate-a214/' + tipfile if embedded else None,
                'shapeInverted': params.get('shapeInverted', False),
                'hardness': 1, 'angle': 0, 'roundness': 1, 'size': size,
                'spacing': max(.03, min(.3, params.get('plotSpacing', .06))),
                'pressureSize': params.get('dynamicsPressureSize', 0) > 0,
                'pressureSizeAmount': max(0, min(1, params.get('dynamicsPressureSize', 0))),
                'pressureOpacity': params.get('dynamicsPressureOpacity', 0) > 0,
                'pressureOpacityAmount': max(0, min(1, params.get('dynamicsPressureOpacity', 0))),
                'pressureSizeCurve': curve(params.get('dynamicsPressureSizeCurve')),
                'pressureOpacityCurve': curve(params.get('dynamicsPressureOpacityCurve')),
                'minSize': params.get('minSize', 0),
                'defaultOpacity': params.get('paintOpacity', 1),
                'defaultSmooth': params.get('plotSmoothing', 0),
            }
            manifest['brushes'].append(brush)
    (DEST / 'presets.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print('Converted', len(manifest['brushes']), 'brushes; embedded tips', sum(b['compatibility'] == 'original-tip' for b in manifest['brushes']))


if __name__ == '__main__':
    main()
