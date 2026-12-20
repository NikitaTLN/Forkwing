import { packager } from '@electron/packager'
import { FuseVersion, FuseV1Options, flipFuses, getCurrentFuseWire, FuseState } from '@electron/fuses'
import { createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, readlink, lstat, writeFile, cp } from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import pngToIco from 'png-to-ico'
import sharp from 'sharp'
import yazl from 'yazl'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'

const meta = JSON.parse(await readFile('package.json', 'utf8'))
const { name, productName, description, author, license, version } = meta
const platform = process.argv[2] || process.platform
const arch = process.argv[3] || process.arch
if (!['win32', 'darwin'].includes(platform) || !['arm64', 'x64'].includes(arch))
  throw new Error('Expected win32 or darwin, followed by x64 or arm64.')
if (platform === 'darwin' && process.platform === 'win32')
  throw new Error('Use macOS or a Linux filesystem with symlink support to package the Mac build.')
const crossMac = platform === 'darwin' && process.platform !== 'darwin'
if (crossMac && !path.isAbsolute(process.env.FORKWING_RCODESIGN ?? ''))
  throw new Error(
    'Cross-packaging a Mac development build requires an absolute FORKWING_RCODESIGN path.',
  )
const temp = await mkdtemp(path.join(tmpdir(), 'forkwing-package-'))
const stage = path.join(temp, 'app')
const output = path.resolve('out')
const distribution = path.resolve('artifacts')
await mkdir(distribution, { recursive: true })
await mkdir(stage)
for (const name of ['main.cjs', 'preload.cjs', 'icon.png', 'ui', 'THIRD-PARTY-NOTICES.txt'])
  await cp(path.join('dist', name), path.join(stage, 'dist', name), { recursive: true })
await writeFile(
  path.join(stage, 'package.json'),
  JSON.stringify({
    name,
    productName,
    description,
    author,
    license,
    version,
    main: meta.main,
  }),
)
await cp('LICENSE', path.join(stage, 'LICENSE'))
const png = 'assets/icon.png'
const icon = path.join(temp, 'forkwing')
function uint(n) {
  const data = Buffer.alloc(4)
  data.writeUInt32BE(n)
  return data
}
if (platform === 'win32') {
  await writeFile(icon + '.ico', await pngToIco(png))
} else {
  const elements = []
  for (const [type, size] of [
    ['icp4', 16],
    ['icp5', 32],
    ['icp6', 64],
    ['ic07', 128],
    ['ic08', 256],
    ['ic09', 512],
    ['ic10', 1024],
  ]) {
    const data = await sharp(png).resize(size, size).png().toBuffer()
    elements.push(Buffer.concat([Buffer.from(type), uint(data.length + 8), data]))
  }
  const bytes = Buffer.concat(elements)
  await writeFile(icon + '.icns', Buffer.concat([Buffer.from('icns'), uint(bytes.length + 8), bytes]))
}
const [appDir] = await packager({
  name: productName,
  dir: stage,
  out: output,
  platform,
  arch,
  overwrite: true,
  electronVersion: meta.devDependencies.electron,
  appBundleId: 'com.nikitatln.forkwing.preview',
  appVersion: version,
  buildVersion: version,
  asar: true,
  prune: false,
  icon,
  appCopyright: 'Copyright © 2026 ' + author,
  win32metadata: { CompanyName: author },
  ...(crossMac ? { asarIntegrityDigest: false } : {}),
})
if (!appDir) throw new Error('The package could not be created on this filesystem.')
const mac = platform === 'darwin'
const bundle = mac ? path.join(appDir, productName + '.app') : appDir
const executable = mac ? bundle : path.join(bundle, productName + '.exe')
const flags = {
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableCookieEncryption]: true,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
  [FuseV1Options.OnlyLoadAppFromAsar]: true,
  [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
}
await flipFuses(executable, {
  version: FuseVersion.V1,
  resetAdHocDarwinSignature: mac && !crossMac,
  ...flags,
})
if (crossMac) {
  const config = path.join(temp, 'adhoc.toml')
  await writeFile(config, '')
  const command = process.env.FORKWING_RCODESIGN
  const env = { HOME: temp }
  execFileSync(command, ['sign', '--config-file', config, '--timestamp-url', 'none', bundle], {
    env,
    stdio: 'inherit',
  })
  // rcodesign 0.29's verify expects CMS even for ad hoc builds. Check the
  // signature metadata here. Gatekeeper and codesign still need a native trial.
  for (const name of [
    path.join('MacOS', productName),
    path.join('Frameworks', 'Electron Framework.framework', 'Electron Framework'),
  ]) {
    const info = execFileSync(
      command,
      ['print-signature-info', '--config-file', config, path.join(bundle, 'Contents', name)],
      { env, encoding: 'utf8' },
    )
    if (!info.includes('CodeSignatureFlags(ADHOC)') || !info.includes('digest_type: sha256'))
      throw new Error('Missing local Mac signature on ' + name)
  }
  console.log('Ad hoc signature metadata present. Verify with codesign on macOS before distribution.')
} else if (mac) {
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'inherit' })
  execFileSync('codesign', ['--verify', '--deep', '--strict', bundle], { stdio: 'inherit' })
}
const result = await getCurrentFuseWire(executable)
for (const [id, value] of Object.entries(flags)) {
  if (result[id] !== (value ? FuseState.ENABLE : FuseState.DISABLE))
    throw new Error('Unexpected Electron fuse state: ' + id)
}
await cp('dist/THIRD-PARTY-NOTICES.txt', path.join(appDir, 'THIRD-PARTY-NOTICES.txt'))

const zip = new yazl.ZipFile()
async function archive(dir, base) {
  for (const entry of await readdir(dir)) {
    const file = path.join(dir, entry)
    const target = base + '/' + entry
    const info = await lstat(file)
    if (info.isSymbolicLink()) {
      const link = await readlink(file)
      if (path.isAbsolute(link)) throw new Error('Unexpected absolute link in bundle')
      zip.addBuffer(Buffer.from(link), target, { mode: 0o120777, compress: false })
    } else if (info.isDirectory()) {
      zip.addEmptyDirectory(target, { mode: 0o40755 })
      await archive(file, target)
    } else zip.addFile(file, target, { mode: info.mode })
  }
}
const filename = path.join(
  distribution,
  productName.replaceAll(' ', '-') + '-' + version + '-' + platform + '-' + arch + '.zip',
)
const finished = pipeline(zip.outputStream, createWriteStream(filename))
if (mac) zip.addFile(path.join(appDir, 'THIRD-PARTY-NOTICES.txt'), 'THIRD-PARTY-NOTICES.txt')
await archive(bundle, productName + (mac ? '.app' : ''))
zip.end()
await finished
console.log('Packaged ' + filename)
