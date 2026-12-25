"""Re-run the existing isolated rehearsals with the repaired controls, never live data."""
from pathlib import Path
import re, shutil, subprocess, tempfile
root = Path(__file__).resolve().parents[2]
patch = (Path(__file__).parent / 'schema.sql').read_text()
functions = re.findall(r'CREATE OR REPLACE FUNCTION.*?END \$\$;', patch, re.S)
# Enforce the live safety requirement as well as exercising the original business scenarios.
for function in functions:
    updates = re.findall(r'UPDATE public\.(?:bazaar|pickup)_payment_release SET [^;]+;', function)
    assert updates and all('WHERE id = true;' in update for update in updates)
for package in ['bazaar-live-payments', 'local-pickup-live-payments']:
    recovery = (root / 'release-candidates' / package / 'recovery.sql').read_text()
    assert all('WHERE id = true;' in update for update in re.findall(r'UPDATE public\.[^;]+;', recovery))
with tempfile.TemporaryDirectory(prefix='payment-release-rehearsal-') as tmp:
    stage = Path(tmp)
    shutil.copytree(root / 'release-candidates', stage / 'release-candidates')
    shutil.copytree(root / 'scripts', stage / 'scripts')
    (stage / 'drizzle/migrations').mkdir(parents=True)
    shutil.copy(root / 'drizzle/migrations/0256_tax_state_register.sql', stage / 'drizzle/migrations')
    for package in ['bazaar-live-payments', 'local-pickup-live-payments']:
        runner = stage / 'release-candidates' / package / 'run.sh'
        lines = runner.read_text().splitlines()
        selected = [f for f in functions if ('bazaar' in f.splitlines()[0]) == package.startswith('bazaar')]
        result = []
        for line in lines:
            result.append(line)
            if line == '$P -v ON_ERROR_STOP=1 --single-transaction -f schema.sql':
                result.extend(['$P -v ON_ERROR_STOP=1 <<\'REPAIRED_CONTROLS\'', '\n\n'.join(selected), 'REPAIRED_CONTROLS'])
        runner.write_text('\n'.join(result) + '\n')
        subprocess.run(['bash', str(runner)], check=True)
print('PASS: all four updates and both recovery scripts target the singleton row.')
