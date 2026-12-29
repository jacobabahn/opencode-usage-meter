// Desktop apps often start without the user's interactive shell PATH.
const path = 'cd "$HOME" || exit 1\nexport PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"\n';

// A pipe would hide a failed run behind awk's own status.
const claude = path + `
command -v claude >/dev/null || { echo none; exit 0; }
out=$(claude -p /usage --output-format stream-json --verbose --no-session-persistence --strict-mcp-config --setting-sources= </dev/null) || exit
printf '%s\\n' "$out" | awk '/usage_report/'
`;

// Keep stdin open through initialization. Only account and limit replies return to Rune.
const codex = path + `
command -v codex >/dev/null || { echo none; exit 0; }
exec python3 -I -c '
import json, signal, subprocess, sys
requests = sys.stdin.read().splitlines()
def expired(*args):
    raise TimeoutError()
signal.signal(signal.SIGALRM, expired)
with subprocess.Popen(["codex", "app-server"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as p:
    try:
        signal.alarm(24)
        print(requests[0], file=p.stdin, flush=True)
        pending = {2, 3}
        for line in p.stdout:
            msg = json.loads(line)
            if "method" in msg:
                continue
            i = msg.get("id")
            if i == 1:
                print(*requests[1:], sep=chr(10), file=p.stdin, flush=True)
            elif i in pending:
                print(line, end="")
                pending.remove(i)
                if not pending:
                    break
    finally:
        signal.alarm(0)
        p.stdin.close()
        try:
            p.wait(timeout=2)
        except subprocess.TimeoutExpired:
            p.kill()
'
`;

const agy = path + `
command -v agy >/dev/null || { echo none; exit 0; }
agy usage --json </dev/null
`;

// Runs the program on its input. A desktop app often cannot find Node, but OpenCode's own program can stand in for it.
const usage = path + `
if command -v node >/dev/null; then exec node -; fi
PATH="$HOME/.opencode/bin:$PATH"
command -v opencode >/dev/null || { echo none; exit 0; }
BUN_BE_BUN=1 exec opencode run -
`;

module.exports = { claude, codex, agy, usage };
