import { join } from 'node:path'
import ts from 'typescript'
import { projectRoot, resolveEngine } from './engine-paths.mjs'

const configPath = join(projectRoot, 'tsconfig.json')
const { engineAliases } = resolveEngine()
const paths = Object.fromEntries(
  Object.entries(engineAliases).map(([alias, directory]) => [alias + '/*', [join(directory, '*')]]),
)
const formatHost = {
  getCanonicalFileName: ts.sys.useCaseSensitiveFileNames ? (name) => name : (name) => name.toLowerCase(),
  getCurrentDirectory: ts.sys.getCurrentDirectory,
  getNewLine: () => ts.sys.newLine,
}

const config = ts.getParsedCommandLineOfConfigFile(configPath, { paths }, {
  ...ts.sys,
  onUnRecoverableConfigFileDiagnostic(diagnostic) {
    process.stderr.write(ts.formatDiagnosticsWithColorAndContext([diagnostic], formatHost))
    process.exitCode = 1
  },
})

if (config) {
  const program = ts.createProgram(config.fileNames, config.options)
  const diagnostics = [...config.errors, ...ts.getPreEmitDiagnostics(program)]
  if (diagnostics.length) {
    process.stderr.write(ts.formatDiagnosticsWithColorAndContext(diagnostics, formatHost))
    process.exitCode = 1
  }
}
