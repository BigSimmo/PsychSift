import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts' / 'export-task-receipt.py'
spec = importlib.util.spec_from_file_location('receipt', SCRIPT)
receipt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(receipt)


class ReceiptTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.data = {
            'task_id': 'example',
            'title': 'test',
            'source_reference': 'test',
            'sanitised': True,
            'lifecycle': 'complete',
            'status': 'Completed',
            'evidence': ['tests'],
            'last_verified': '2025-01-01T00:00:00Z',
        }

    def save(self, data, remote_url=None, push_urls=None):
        fetch_url = remote_url or ('ssh://git@github.com/' + receipt.REPOSITORY + '.git')
        push_out = fetch_url if push_urls is None else '\n'.join(push_urls)

        def fake_run(args, **kwargs):
            cmd = args[3:]
            if cmd[:2] == ['remote', 'get-url']:
                out = push_out if '--push' in cmd else fetch_url
            else:
                out = 'a' * 40 if cmd[:2] == ['rev-parse', 'HEAD'] else ''
            return type('Result', (), {'stdout': out})()

        with patch.object(receipt.subprocess, 'run', side_effect=fake_run):
            return receipt.export(data, self.folder, self.folder)

    def test_malformed(self):
        for data in (
            [],
            None,
            {'sanitised': True},
            dict(self.data, dependencies={}),
            dict(self.data, last_verified=123),
            dict(self.data, last_verified=''),
            dict(self.data, last_verified='2025-01-01T00:00:00'),
            dict(self.data, last_verified='2025-01-01Z00:00:00'),
            dict(self.data, task_id=None),
            dict(self.data, evidence=['  ']),
            dict(self.data, dependencies=[None]),
            dict(self.data, status='Blocked', lifecycle='checkpoint'),
            dict(self.data, status='Blocked', lifecycle='blocked', blocker=' '),
        ):
            with self.subTest(data=data), self.assertRaises(ValueError):
                self.save(data)

    def test_checkpoint_preserves_verification_without_advancing_it(self):
        self.save(self.data)
        update = dict(self.data, lifecycle='checkpoint', status='In progress')
        del update['last_verified']
        for evidence in (['tests'], ['new']):
            result = json.loads(self.save(dict(update, evidence=evidence)).read_text())
            self.assertEqual(result['task']['last_verified'], self.data['last_verified'])
        with self.assertRaises(ValueError):
            self.save(dict(update, evidence=['new'], last_verified='2025-01-02T00:00:00Z'))
        blocked = self.save(dict(update, status='Blocked', blocker='waiting on review', evidence=['new']))
        self.assertEqual(json.loads(blocked.read_text())['task']['last_verified'], self.data['last_verified'])

    def test_equivalent_timestamps_and_saved_receipt_validation(self):
        path = self.save(dict(self.data, evidence=[], status='In progress', lifecycle='checkpoint'))
        for equivalent in ('2025-01-01T00:00:00+00:00', '2025-01-01T08:00:00+08:00', '2025-01-01T00:00:00z'):
            result = self.save(dict(self.data, evidence=[], status='In progress', lifecycle='checkpoint', last_verified=equivalent))
            self.assertEqual(result, path)
        with self.assertRaises(ValueError):
            self.save(dict(self.data, evidence=[], status='In progress', lifecycle='checkpoint', last_verified='2024-12-31T23:59:59Z'))

        # Omitted evidence vs [] and omitted source_revision vs "" must not bypass refresh guard.
        unrev = {k: v for k, v in self.data.items() if k not in ('evidence', 'source_revision')}
        unrev.update(status='In progress', lifecycle='checkpoint')
        self.save(unrev)
        with self.assertRaises(ValueError):
            self.save(dict(unrev, evidence=[], source_revision='', last_verified='2025-01-02T00:00:00Z'))

        # Corrupt saved timestamps (blank, empty, naive) fail cleanly with ValueError.
        for bad_prior in ('', '   ', '2025-01-01T00:00:00', 123):
            saved = json.loads(path.read_text(encoding='utf-8'))
            saved['task']['last_verified'] = bad_prior
            path.write_text(json.dumps(saved), encoding='utf-8')
            with self.subTest(bad_prior=bad_prior), self.assertRaises(ValueError):
                update = dict(self.data, lifecycle='checkpoint', status='In progress')
                del update['last_verified']
                self.save(update)

    def test_remote_identity_and_push_urls(self):
        repo_url = 'https://github.com/' + receipt.REPOSITORY
        self.save(self.data, remote_url=repo_url + '/')
        self.save(self.data, remote_url=repo_url + '.git/')
        with self.assertRaises(ValueError):
            self.save(self.data, push_urls=['https://github.com/BigSimmo/Unrelated.git'])
        with self.assertRaises(ValueError):
            self.save(self.data, push_urls=[])

    def test_failed_replacement_preserves_old_receipt(self):
        path = self.save(self.data)
        before = path.read_bytes()
        with patch.object(Path, 'replace', side_effect=OSError), self.assertRaises(OSError):
            self.save(dict(self.data, title='changed'))
        self.assertEqual(path.read_bytes(), before)
        self.assertEqual(list(path.parent.iterdir()), [path])
        with patch.object(receipt.json, 'dump', side_effect=OSError), self.assertRaises(OSError):
            self.save(dict(self.data, title='changed'))
        self.assertEqual(path.read_bytes(), before)
        self.assertEqual(list(path.parent.iterdir()), [path])
        self.assertEqual(json.loads(self.save(dict(self.data, title='changed')).read_text())['task']['title'], 'changed')

    def test_cli_input_guards(self):
        secret_file = self.folder / '.env.local'
        secret_file.write_text(json.dumps(self.data), encoding='utf-8')
        env_link = self.folder / 'linked.json'
        env_link.symlink_to(secret_file)
        with self.assertRaises(ValueError):
            receipt.read_input(env_link)

        oversized = self.folder / 'big.json'
        oversized.write_text(' ' * 32769, encoding='utf-8')
        with self.assertRaises(ValueError):
            receipt.read_input(oversized)

        if hasattr(os, 'mkfifo'):
            fifo = self.folder / 'pipe.json'
            os.mkfifo(fifo)
            with self.assertRaises(ValueError):
                receipt.read_input(fifo)

        valid_file = self.folder / 'valid.json'
        valid_file.write_text(json.dumps(self.data), encoding='utf-8')
        valid_link = self.folder / 'valid-link.json'
        valid_link.symlink_to(valid_file)
        self.assertEqual(receipt.read_input(valid_link)['task_id'], self.data['task_id'])

        # CLI must not print input contents on rejection.
        bad = self.folder / 'bad.json'
        bad.write_text('{"secret_marker":"do-not-print"}', encoding='utf-8')
        proc = subprocess.run(
            [sys.executable, str(SCRIPT), '--input', str(bad), '--output-directory', str(self.folder / 'out')],
            capture_output=True,
            text=True,
        )
        self.assertEqual(proc.returncode, 1)
        self.assertNotIn('do-not-print', proc.stderr + proc.stdout)
        self.assertFalse((self.folder / 'out').exists())


if __name__ == '__main__':
    unittest.main()
