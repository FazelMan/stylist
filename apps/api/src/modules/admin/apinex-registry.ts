import { ApinexRegistry } from '../../infra/apinex-registry';
export { ApinexRegistry };
async function enroll() {
  let key = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    key += String(chunk);
    if (key.length > 1024) throw Error();
  }
  const result = await new ApinexRegistry().change({ action: 'add', key });
  process.stdout.write('APINEX ' + result + '\n');
  if (result !== 'ok') process.exitCode = 1;
}
if (require.main === module)
  void enroll().catch(() => {
    process.stderr.write('APINEX enrollment failed\n');
    process.exitCode = 1;
  });
