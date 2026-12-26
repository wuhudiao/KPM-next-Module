import { exec, spawn, toast } from 'kernelsu-alt';
import { modDir, persistDir, escapeShell } from '../index.js';
import { getString } from '../language.js';

function uInt2String(ver) {
    const val = typeof ver === 'string' ? parseInt(ver, 16) : ver;

    const major = (val & 0xff0000) >> 16;
    const minor = (val & 0x00ff00) >> 8;
    const patch = (val & 0x0000ff);

    return `${major}.${minor}.${patch}`;
}

function parseIni(str) {
    const result = {};
    let currentSection = null;
    str.split('\n').forEach(line => {
        line = line.trim();
        if (!line || line.startsWith(';')) return;
        if (line.startsWith('[') && line.endsWith(']')) {
            currentSection = line.slice(1, -1);
            result[currentSection] = {};
        } else if (line.includes('=')) {
            const parts = line.split('=');
            const key = parts[0].trim();
            const value = parts.slice(1).join('=').trim();
            if (currentSection) {
                result[currentSection][key] = value;
            } else {
                result[key] = value;
            }
        }
    });
    return result;
}

async function getInstalledVersion() {
    if (import.meta.env.DEV) return uInt2String('c06');
    const working = await exec(`kpatch hello`, { env: { PATH: `${modDir}/bin` } });
    if (working.stdout.trim() === '') return null;
    const version = await exec(`kpatch kpver`, { env: { PATH: `${modDir}/bin` } });
    return uInt2String(version.stdout.trim());
}

let bootSlot = '';
let bootDev = '';
let kimgInfo = { banner: '', patched: false };
let kpimgInfo = { version: '', compile_time: '', config: '' };
let existedExtras = [];
let newExtras = [];

async function getKpimgInfo() {
    if (kpimgInfo.version) {
        document.getElementById('kpimg-version').textContent = getString('info_version', uInt2String(kpimgInfo.version));
        document.getElementById('kpimg-time').textContent = getString('info_time', kpimgInfo.compile_time);
        document.getElementById('kpimg-config').textContent = getString('info_config', kpimgInfo.config);
        document.getElementById('kpimg').classList.remove('animate-hidden');
        return;
    }
    const result = await exec(`kptools -l -k ${modDir}/bin/kpimg`, { env: { PATH: `${modDir}/bin` } });
    if (import.meta.env.DEV) {
        result.stdout = `[kpimg]\nversion=0xc06\ncompile_time=11:08:10 Dec 30 2025\nconfig=linux,release`;
    }
    const ini = parseIni(result.stdout);
    if (ini.kpimg) {
        kpimgInfo.version = ini.kpimg.version;
        kpimgInfo.compile_time = ini.kpimg.compile_time;
        kpimgInfo.config = ini.kpimg.config;

        document.getElementById('kpimg-version').textContent = getString('info_version', uInt2String(ini.kpimg.version));
        document.getElementById('kpimg-time').textContent = getString('info_time', ini.kpimg.compile_time);
        document.getElementById('kpimg-config').textContent = getString('info_config', ini.kpimg.config);
    }
    document.getElementById('kpimg').classList.remove('animate-hidden');
}

function extractBootimg(bootDev) {
    const child = spawn('magiskboot', ['unpack', bootDev], {
        cwd: `${modDir}/tmp`,
        env: { PATH: `${modDir}/bin:/data/adb/ksu/bin:/data/adb/magisk:$PATH` }
    });
    child.on('exit', () => {
        parseBootimg();
    });
}

async function parseBootimg() {
    if (import.meta.env.DEV) {
        document.getElementById('kernel-info').textContent = `6.18-Linux`;
        document.getElementById('kernel').classList.remove('animate-hidden');
        return;
    }

    let stdout = '', stderr = '';
    const result = spawn('kptools', ['-l', '-i', 'kernel'], {
        cwd: `${modDir}/tmp`,
        env: { PATH: `${modDir}/bin:${modDir}/tmp:$PATH` }
    });

    result.stdout.on('data', (data) => stdout += data + '\n');
    result.stderr.on('data', (data) => stderr += data);

    const errno = await new Promise((resolve) => {
        result.on('exit', (code) => resolve(code));
    });

    if (errno !== 0) {
        toast(getString('msg_failed_parse_kernel', stderr));
        return;
    }

    const ini = parseIni(stdout);

    if (ini.kernel) {
        kimgInfo.banner = ini.kernel.banner;
        kimgInfo.patched = ini.kernel.patched === 'true';

        // Kernel info card
        document.getElementById('kernel-info').textContent = kimgInfo.banner;
        document.getElementById('kernel').classList.remove('animate-hidden');

        if (kimgInfo.patched && ini.kpimg) {
            // Parse extras
            existedExtras = [];
            let kpmNum = parseInt(ini.kernel.extra_num);
            if (isNaN(kpmNum) && ini.extras) {
                kpmNum = parseInt(ini.extras.num);
            }

            if (kpmNum > 0) {
                for (let i = 0; i < kpmNum; i++) {
                    const extra = ini[`extra ${i}`];
                    if (extra && extra.type.toUpperCase() === 'KPM') {
                        existedExtras.push({
                            type: 'KPM',
                            name: extra.name,
                            event: extra.event || 'pre-kernel-init',
                            args: extra.args || '',
                            version: extra.version,
                            license: extra.license,
                            author: extra.author,
                            description: extra.description,
                            isNew: false
                        });
                    }
                }
            }
        }
    }
}

async function extractAndParseBootimg() {
    if (bootDev) {
        document.getElementById('bootimg').classList.remove('animate-hidden');
        extractBootimg(bootDev);
        return;
    }

    // Prepare work directory
    const prepare = spawn(`mkdir -p ${modDir}/tmp && rm -rf ${modDir}/tmp/* && cp ${modDir}/bin/kpimg ${modDir}/tmp/`);
    await new Promise((resolve) => {
        prepare.on('exit', () => resolve());
    });

    // get slot and device
    const result = spawn('busybox', ['sh', `${modDir}/patch/boot_extract.sh`], {
        env: { PATH: `${modDir}/bin:/data/adb/ksu/bin:/data/adb/magisk:$PATH`, ASH_STANDALONE: '1' }
    });

    result.stdout.on('data', (data) => {
        if (data.match(/SLOT=(.*)/)) {
            bootSlot = data.match(/SLOT=(.*)/)[1].trim();
        } else if (data.match(/BOOTIMAGE=(.*)/)) {
            bootDev = data.match(/BOOTIMAGE=(.*)/)[1].trim();
        }
    });

    let stderr = '';
    result.stderr.on('data', (data) => stderr += data);

    const errno = await new Promise((resolve) => {
        result.on('exit', (code) => resolve(code));
    });

    if (errno !== 0 && !import.meta.env.DEV) {
        toast(getString('msg_boot_extract_failed'), stderr);
        document.getElementById('bootimg-device').textContent = getString('msg_failed_locate_boot');
        return;
    }

    // Bootimg info card
    document.getElementById('bootimg-slot').textContent = bootSlot ? getString('info_slot', bootSlot) : '';
    document.getElementById('bootimg-device').textContent = bootDev ? getString('info_device', bootDev) : getString('info_device_unknown');
    document.getElementById('bootimg').classList.remove('animate-hidden');

    if (bootDev || import.meta.env.DEV) {
        extractBootimg(bootDev);
    }
}

function addEmbeddedKpm(extra) {
    newExtras.push(extra);
}

async function loadPendingEmbeds() {
    const ls = await exec(`ls -1 ${persistDir}/embed/*.kpm 2>/dev/null`);
    if (ls.errno !== 0 || !ls.stdout.trim()) return;
    for (const file of ls.stdout.trim().split('\n').filter(Boolean)) {
        if (newExtras.some(extra => extra.path === file)) continue;
        const res = await exec(`kptools -l -M ${escapeShell(file)}`, { env: { PATH: `${modDir}/bin` } });
        if (res.errno !== 0) continue;
        const ini = parseIni(res.stdout);
        if (ini.kpm && ini.kpm.name) {
            newExtras.push({
                type: 'KPM',
                name: ini.kpm.name,
                version: ini.kpm.version,
                license: ini.kpm.license,
                author: ini.kpm.author,
                description: ini.kpm.description,
                event: 'pre-kernel-init',
                args: '',
                path: file,
                isNew: true
            });
        }
    }
}

async function removeEmbeddedKpm(name) {
    const flashToDevice = document.getElementById('flash-to-device');
    const env = { PATH: `${modDir}/bin:/data/adb/ksu/bin:/data/adb/magisk:$PATH` };

    const extract = await exec(`busybox sh ${modDir}/patch/boot_extract.sh`, {
        env: { ...env, ASH_STANDALONE: '1' }
    });
    const match = extract.stdout.match(/BOOTIMAGE=(.*)/);
    if (extract.errno !== 0 || !match) return { ok: false, msg: getString('msg_boot_extract_failed') };
    const bootDev = match[1].trim();

    await exec(`rm -rf ${modDir}/tmp && mkdir -p ${modDir}/tmp && cp ${modDir}/bin/kpimg ${modDir}/tmp/`);
    const unpack = await exec(`magiskboot unpack "${bootDev}"`, { cwd: `${modDir}/tmp`, env });
    if (unpack.errno !== 0) return { ok: false, msg: getString('msg_error', unpack.stderr || unpack.stdout) };

    const list = await exec(`kptools -l -i kernel`, {
        cwd: `${modDir}/tmp`,
        env: { PATH: `${modDir}/bin:${modDir}/tmp:$PATH` }
    });
    if (list.errno !== 0) return { ok: false, msg: getString('msg_error', list.stderr || list.stdout) };

    const ini = parseIni(list.stdout);
    let extraNum = parseInt(ini.kernel?.extra_num);
    if (isNaN(extraNum) && ini.extras) extraNum = parseInt(ini.extras.num);
    const extras = [];
    for (let i = 0; i < extraNum; i++) {
        const extra = ini[`extra ${i}`];
        if (extra) extras.push(extra);
    }
    const isTarget = (extra) => (extra.name || '') === name && (extra.type || '').toLowerCase() === 'kpm';
    if (!extras.some(isTarget)) {
        await exec(`rm -rf ${modDir}/tmp`);
        return { ok: false, msg: getString('msg_embedded_not_found', name) };
    }

    const flash = flashToDevice.selected;
    const args = ['sh', `${modDir}/patch/boot_patch.sh`, bootDev, flash ? 'true' : 'false'];
    extras.filter(extra => !isTarget(extra)).forEach(extra => {
        args.push('-E', extra.name);
        if (extra.args) args.push('-A', extra.args);
        if (extra.event) args.push('-V', extra.event);
        if (extra.type) args.push('-T', extra.type.toLowerCase());
    });

    const proc = spawn('busybox', args, {
        cwd: `${modDir}/tmp`,
        env: { ...env, ASH_STANDALONE: '1' }
    });
    let output = '';
    proc.stdout.on('data', (data) => output += data);
    proc.stderr.on('data', (data) => output += data);
    const code = await new Promise((resolve) => proc.on('exit', resolve));
    await exec(`rm -rf ${modDir}/tmp`);
    if (code !== 0) return { ok: false, msg: getString('msg_error', output) };

    await exec(`kpatch kpm unload ${escapeShell(name)}`, { env: { PATH: `${modDir}/bin` } });
    return { ok: true, flashed: flash };
}

function patch(type) {
    const terminal = document.querySelector('#patch-terminal');
    const pageContent = terminal.closest('.page-content');
    const flashToDevice = document.getElementById('flash-to-device');

    const onOutput = (data) => {
        terminal.innerHTML += `<div>${data}</div>`;
        pageContent.scrollTo({ top: pageContent.scrollHeight, behavior: 'smooth' });
    };

    if (!bootDev) {
        terminal.textContent = getString('msg_error_no_boot_image');
        return;
    }

    let args = ['sh'];
    if (type === "patch") {
        args.push(
            `${modDir}/patch/boot_patch.sh`,
            bootDev,
            flashToDevice.selected ? 'true' : 'false'
        );

        // New kpm
        newExtras.forEach(extra => {
            args.push('-M', extra.path);
            if (extra.args) args.push('-A', extra.args);
            if (extra.event) args.push('-V', extra.event);
            args.push('-T', 'kpm');
        });

        // Embeded kpm
        existedExtras.forEach(extra => {
            args.push('-E', extra.name);
            if (extra.args) args.push('-A', extra.args);
            if (extra.event) args.push('-V', extra.event);
            args.push('-T', 'kpm');
        });
    } else {
        // Unpatch logic
        args.push(`${modDir}/patch/boot_unpatch.sh`, bootDev);
    }

    const process = spawn(
        `busybox`,
        args,
        {
            cwd: `${modDir}/tmp`,
            env: {
                PATH: `${modDir}/bin:/data/adb/ksu/bin:/data/adb/magisk:$PATH`,
                ASH_STANDALONE: '1'
            }
        }
    );
    process.stdout.on('data', onOutput);
    process.stderr.on('data', onOutput);
    process.on('exit', (code) => {
        if (code === 0) {
            document.getElementById('reboot-fab').classList.remove('hide');
            bootSlot = '';
            bootDev = '';
            kimgInfo = { banner: '', patched: false };
            newExtras = [];
        }
        exec(`rm -rf ${modDir}/tmp`);
        if (code === 0) exec(`rm -rf ${persistDir}/embed`);
    });
}

export { getKpimgInfo, extractAndParseBootimg, getInstalledVersion, patch, addEmbeddedKpm, removeEmbeddedKpm, loadPendingEmbeds }
