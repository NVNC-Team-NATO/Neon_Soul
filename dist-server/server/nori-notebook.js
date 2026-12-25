import { closeSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, writeFileSync, } from 'node:fs';
import { join } from 'node:path';
export const shelves = ['Diary', 'Memories', 'Collections', 'Notes', 'Letters', 'Drawings'];
const isShelf = (s) => typeof s === 'string' && shelves.some((v) => s === v);
function isPage(id) {
    if (typeof id !== 'string')
        return false;
    const parts = id.split('/');
    return parts.length === 2 && isShelf(parts[0]) && /^\d{4}-\d\d-\d\d(?:-\d{3})?\.txt$/.test(parts[1]);
}
const dateKey = (d) => [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
].join('-');
function directory(path) {
    try {
        mkdirSync(path, { mode: 0o700 });
    }
    catch (error) {
        if (error.code !== 'EEXIST')
            throw error;
    }
    const info = lstatSync(path);
    if (info.isSymbolicLink() || !info.isDirectory())
        throw Error('Invalid notebook directory');
    return path;
}
// Only notebook-created pages are addressable. Other files in the folder belong to the owner.
export class NoriNotebook {
    desktop;
    root;
    ids = [];
    constructor(parent, desktop) {
        this.desktop = desktop;
        this.root = join(parent, 'Nori');
    }
    mailbox() {
        return this.desktop ? directory(join(this.desktop, 'Nori')) : this.folder();
    }
    folder() {
        const root = directory(this.root);
        for (const shelf of shelves)
            directory(join(root, shelf));
        return root;
    }
    restore(saved) {
        this.ids = Array.isArray(saved) ? [...new Set(saved.filter(isPage))] : [];
    }
    index() {
        return [...this.ids];
    }
    recent() {
        const ids = this.ids.slice(-12);
        const diary = this.ids
            .slice()
            .reverse()
            .find((id) => id.startsWith('Diary/'));
        if (diary && !ids.includes(diary))
            ids.unshift(diary);
        return ids;
    }
    write(shelf, body, at = Date.now()) {
        if (!isShelf(shelf) ||
            typeof body !== 'string' ||
            !body.trim() ||
            body.length > 2400 ||
            /\0|\[\[/.test(body))
            throw Error('Invalid notebook entry');
        const date = dateKey(new Date(at));
        const page = '\uFEFF' + date + '\r\n\r\n' + body.trim().replace(/\r\n?|\n/g, '\r\n') + '\r\n';
        return this.create(shelf, date, page, shelf === 'Letters' && !!this.desktop);
    }
    create(shelf, date, page, deliver = false) {
        const dir = deliver ? this.mailbox() : directory(join(directory(this.root), shelf));
        for (let i = 0; i <= 999; i++) {
            const name = (deliver ? '来自 Nori 的信 - ' : '') +
                date +
                (i ? '-' + String(i).padStart(3, '0') : '') +
                '.txt';
            const id = shelf + '/' + name;
            if (this.ids.includes(id))
                continue;
            try {
                writeFileSync(join(dir, name), page, { flag: 'wx', mode: 0o600 });
                if (deliver)
                    return name;
                this.ids.push(id);
                return id;
            }
            catch (error) {
                if (error.code !== 'EEXIST')
                    throw error;
            }
        }
        throw Error('Notebook daily limit reached');
    }
    copyFrom(previous) {
        const pending = [];
        for (const id of previous.index()) {
            try {
                const [shelf, name] = id.split('/');
                this.create(shelf, name.slice(0, 10), previous.readFile(id));
            }
            catch (error) {
                if (error.code !== 'ENOENT')
                    pending.push(id);
            }
        }
        return pending;
    }
    read(id) {
        return this.readFile(id)
            .replace(/^\uFEFF/, '')
            .slice(0, 3000);
    }
    readFile(id) {
        if (!isPage(id) || !this.ids.includes(id))
            throw Error('Unknown notebook page');
        const [shelf, name] = id.split('/');
        const file = join(directory(join(directory(this.root), shelf)), name);
        const stat = lstatSync(file);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 12_000)
            throw Error('Invalid notebook file');
        const fd = openSync(file, 'r');
        try {
            const actual = fstatSync(fd);
            if (actual.dev !== stat.dev || actual.ino !== stat.ino || actual.size > 12_000)
                throw Error('Notebook page changed');
            return readFileSync(fd, 'utf8');
        }
        finally {
            closeSync(fd);
        }
    }
}
