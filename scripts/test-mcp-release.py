"""Regression cases for pre/post release drift, using the candidate tarball."""
import copy
import importlib.util
import sys
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('release_contract', Path(__file__).with_name('mcp-release.py'))
release = importlib.util.module_from_spec(spec)
assert spec.loader
spec.loader.exec_module(release)

ARCHIVE = Path(sys.argv.pop(1)).read_bytes()
PACKAGE, _ = release.inspect(ARCHIVE)


class ReleaseContract(unittest.TestCase):
    def setUp(self):
        self.expected = release.server_for(PACKAGE, ARCHIVE)
        self.actual = copy.deepcopy(self.expected)

    def test_candidate(self):
        release.verify_server(self.actual, self.expected)

    def test_stale_catalog_pin(self):
        self.actual['packages'][0]['version'] = '0.1.3'
        with self.assertRaisesRegex(release.Drift, r'package mismatch: version'):
            release.verify_server(self.actual, self.expected)

    def test_wrong_transport(self):
        self.actual['remotes'][0]['type'] = 'stdio'
        with self.assertRaisesRegex(release.Drift, 'manifest mismatch: remotes'):
            release.verify_server(self.actual, self.expected)

    def test_missing_secret(self):
        self.actual['packages'][0]['environmentVariables'][0].pop('isSecret')
        with self.assertRaisesRegex(release.Drift, 'required/secret'):
            release.verify_server(self.actual, self.expected)

    def test_missing_source_hash(self):
        manifest = copy.deepcopy(self.actual)
        with self.assertRaisesRegex(release.Drift, 'release source hashes'):
            release.add_source_proof(manifest, checked=self.actual)

    def test_wrong_source_hash(self):
        hashes = {path: '0' * 64 for path in release.SOURCES}
        for doc in (self.actual, self.expected):
            doc['_meta'][release.PUBLISHER]['sourceFilesSha256'] = dict(hashes)
        self.actual['_meta'][release.PUBLISHER]['sourceFilesSha256']['src/index.ts'] = '1' * 64
        with self.assertRaisesRegex(release.Drift, 'source/SRI mismatch'):
            release.verify_server(self.actual, self.expected)

    def test_wrong_integrity(self):
        publisher = self.actual['_meta']['io.modelcontextprotocol.registry/publisher-provided']
        publisher['npmDistIntegrity'] = 'sha512-other'
        with self.assertRaisesRegex(release.Drift, 'source/SRI mismatch'):
            release.verify_server(self.actual, self.expected)


if __name__ == '__main__':
    unittest.main()
