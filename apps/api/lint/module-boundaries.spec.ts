import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const apiRoot = join(here, '..');

/** Runs oxlint with only SkyOps' own rules over the fixtures and returns its report. */
function lintFixtures(): string {
  try {
    return execFileSync(
      'pnpm',
      [
        'exec',
        'oxlint',
        '--disable-oxc-plugin',
        '--disable-typescript-plugin',
        '--disable-unicorn-plugin',
        '-A',
        'all',
        '-c',
        join(here, 'fixtures', '.oxlintrc.json'),
        join(here, 'fixtures', 'src'),
      ],
      { cwd: apiRoot, encoding: 'utf8' },
    );
  } catch (error) {
    return (error as { stdout: string }).stdout;
  }
}

describe('skyops/module-boundaries', () => {
  const report = lintFixtures();

  it("flags an import of another module's internal file", () => {
    expect(report).toContain('alpha/internal/bad.ts');
    expect(report).toContain("an internal file of module 'beta'");
  });

  it("allows another module's public index and the module's own files", () => {
    expect(report).not.toContain('alpha/good.ts');
  });
});

describe('skyops/no-wall-clock', () => {
  const report = lintFixtures();

  it('flags new Date() and Date.now() in a module', () => {
    expect(report).toContain('alpha/wall-clock-bad.ts');
    expect(report).toContain('new Date() reads the wall clock');
    expect(report).toContain('Date.now() reads the wall clock');
  });

  it('allows parsing and copying dates', () => {
    expect(report).not.toContain('wall-clock-good.ts');
  });
});
