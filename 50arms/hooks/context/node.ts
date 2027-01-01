// The Node the plugin's own programs run on: the platform server (the manifest's start entry names the same variable), the npm that installs it, and every script a hook starts.
// A machine that runs agents on a repo's own base image, which may hold an old Node or none, names the full path of its own Node in the variable. Where it is not set, the
// programs run on the `node` of the environment. The variable is never put on PATH: the agent's commands and the repo's own hooks and tool servers keep the repo's Node.
// Pure: register.tsx reads the variable and looks for the file.

export const NODE_VARIABLE = 'FIFTY_ARMS_NODE'
export const ENVIRONMENT_NODE = 'node'

// What the person and the agent are told when the variable names no file. Claude Code's own error for the server that then cannot start names neither the variable nor the path.
export function missingNodeLine(path: string): string {
  return `50 Arms cannot run in this session: ${NODE_VARIABLE} names the Node at "${path}", and there is no such file. The 50 Arms server and the plugin's scripts run on that Node and on no other, so this session has no 50 Arms tools. Correct ${NODE_VARIABLE}, or unset it to use the \`node\` on the PATH, then start a new session.`
}
