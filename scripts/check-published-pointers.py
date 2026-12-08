#!/usr/bin/env python3
"""Compare the active public release without downloading the npm package."""
import re
import runpy
import sys
from pathlib import Path

release = runpy.run_path(str(Path(__file__).with_name('mcp-release.py')))
NAME = release['NAME']
ID = release['ID']
PUBLISHER = release['PUBLISHER']


def check(read_json):
    require = release['expect']
    npm = read_json(f"{release['NPM']}/{NAME}/latest")
    version = npm.get('version', '')
    require(npm.get('name') == NAME and npm.get('mcpName') == ID, 'Unexpected npm identity')
    require(isinstance(version, str) and re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', version),
            'Invalid npm release version')

    official = read_json(release['REGISTRY'] + '/versions/latest')['server']
    packages = official.get('packages', [])
    require(official.get('name') == ID and official.get('version') == version and
            len(packages) == 1 and packages[0].get('identifier') == NAME and
            packages[0].get('version') == version,
            f"Public release out of sync. npm latest {version}, MCP Registry {official.get('version')}, "
            f"package pins {[p.get('version') for p in packages]}")

    tag = release['RAW'] + '/v' + version
    manifest = read_json(tag + '/server.json')
    package = read_json(tag + '/package.json')
    for field in ('name', 'version', 'mcpName', 'repository', 'bugs'):
        require(field in npm and package.get(field) == npm[field], f'Public tag differs on {field}')
    proof = manifest['_meta'][PUBLISHER]
    integrity = npm['dist']['integrity']
    require(isinstance(integrity, str) and re.fullmatch(r'sha512-[A-Za-z0-9+/]{86}==', integrity),
            'Missing or invalid npm SRI')
    require(manifest.get('name') == ID and manifest.get('version') == version and
            proof.get('npmDistIntegrity') == integrity and
            proof.get('packageSource') == release['REPO'] + '/tree/v' + version,
            'Tagged manifest does not describe this npm release')
    release['verify_server'](official, manifest)
    return version


if __name__ == '__main__':
    try:
        version = check(release['remote_json'])
        print(f'Public npm, GitHub tag and MCP Registry agree on {NAME}@{version}')
    except (ValueError, KeyError, TypeError, OSError) as exc:
        sys.exit(f'Public release verification failed: {exc}')
