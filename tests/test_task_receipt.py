import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('receipt', Path(__file__).resolve().parents[1] / 'scripts' / 'export-task-receipt.py')
receipt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(receipt)


class ReceiptTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.data = dict(task_id='example', title='test', source_reference='test', sanitised=True,
                         lifecycle='complete', status='Completed', evidence=['tests'],
                         last_verified='2025-01-01T00:00:00Z')

    def save(self, data):
        with patch.object(receipt.subprocess, 'run') as run:
            run.return_value.stdout = 'ssh://git@github.com/' + receipt.REPOSITORY + '.git'
            return receipt.export(data, self.folder, self.folder)

    def test_malformed(self):
        for data in ([], None, {'sanitised': True}, dict(self.data, dependencies={}),
                     dict(self.data, last_verified=123), dict(self.data, task_id=None),
                     dict(self.data, evidence=['  ']), dict(self.data, dependencies=[None]),
                     dict(self.data, status='Blocked', lifecycle='checkpoint'),
                     dict(self.data, status='Blocked', lifecycle='blocked', blocker=' ')):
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

    def test_failed_replacement_preserves_old_receipt(self):
        path = self.save(self.data)
        before = path.read_bytes()
        with patch.object(Path, 'replace', side_effect=OSError), self.assertRaises(OSError):
            self.save(dict(self.data, title='changed'))
        self.assertEqual(path.read_bytes(), before)
        self.assertEqual(list(path.parent.iterdir()), [path])
        self.assertEqual(json.loads(self.save(dict(self.data, title='changed')).read_text())['task']['title'], 'changed')


if __name__ == '__main__':
    unittest.main()
