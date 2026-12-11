/* Shared by the space runtime and /code/. File keys and registry match existing installations. */
(function () {
    'use strict';
    var registryKey = 'userSpaces_v1', connection;
    var reserved = /^(?:code|production|docs|character|settings|official-site|assets|static|plugin-marketplace|vendor|sr-assets|character-packs|__proto__|prototype|constructor)$/i;
    function valid(id) { return /^[a-zA-Z0-9_-]{1,32}$/.test(id) && !reserved.test(id); }
    function registry() {
        var reg = JSON.parse(localStorage.getItem(registryKey) || '{}');
        if (!Array.isArray(reg.spaces)) reg.spaces = [];
        return reg;
    }
    function db() {
        if (!connection) connection = new Promise(function (resolve, reject) {
            var req = indexedDB.open('myswUserSpace', 1);
            req.onupgradeneeded = function () { req.result.createObjectStore('code'); };
            req.onsuccess = function () { var d = req.result; d.onversionchange = function () { d.close(); connection = null; }; resolve(d); };
            req.onerror = function () { reject(req.error); };
        }).catch(function (err) { connection = null; throw err; });
        return connection;
    }
    async function access(id, op, value) {
        var d = await db();
        return new Promise(function (resolve, reject) {
            var tx = d.transaction('code', op === 'get' ? 'readonly' : 'readwrite');
            var store = tx.objectStore('code'), key = 'userSpace_code_' + id;
            var req = op === 'get' ? store.get(key) : op === 'delete' ? store.delete(key) : store[op](value, key);
            tx.oncomplete = function () { resolve(req.result); };
            tx.onabort = tx.onerror = function () { reject(tx.error || req.error || new Error('空间存储失败')); };
        });
    }
    var api = {
        valid: valid,
        starter: function () {
            return {
                'index.html': '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>我的空间</title><link rel="stylesheet" href="style.css"></head><body><main><h1>我的代码空间</h1><p>可以直接编辑文件，也可以告诉 AI 你想做什么。</p><button id="hello">试一下</button></main><script src="app.js"><\/script></body></html>',
                'style.css': 'body{margin:0;min-height:100vh;display:grid;place-items:center;background:#171a21;color:#e9ecf4;font:16px/1.7 system-ui}main{padding:2rem;max-width:36rem}button{font:inherit;color:inherit;background:#423b51;border:1px solid #80738e;border-radius:.6rem;padding:.4rem 1rem;cursor:pointer}',
                'app.js': 'document.querySelector("#hello").onclick = function () { this.textContent = "空间运行正常"; };'
            };
        },
        site: async function (root) {
            var files = { __site: true };
            await Promise.all(['index.html', 'i18n.js', 'script-loader.js', 'boot-splash.js', 'app-dialogs.js', 'mysw-core.js', 'mysw-core.css'].map(async function (name) {
                var response = await fetch(new URL(name, root));
                if (!response.ok) throw new Error('副本文件读取失败：' + name);
                files[name] = await response.text();
            }));
            return files;
        },
        list: function () { return registry().spaces.slice(); },
        load: function (id) { return access(id, 'get'); },
        save: function (id, files) { return access(id, 'put', files); },
        remove: function (id) { return access(id, 'delete'); },
        create: async function (id, files) {
            if (!valid(id)) throw new Error('空间 ID 需为 1–32 位字母、数字、- 或 _，且不能是站点保留路径。');
            if (api.list().some(function (s) { return s.id === id; })) throw new Error('空间 ID 已存在');
            await access(id, 'add', files); // Never overwrite a space created in another tab.
            try {
                var reg = registry();
                reg.spaces.push({ id: id, name: id, createdAt: Date.now(), ui: reg.settings && reg.settings.defaultUi === 'workbench' ? 'workbench' : 'classic' });
                localStorage.setItem(registryKey, JSON.stringify(reg));
            } catch (err) { await api.remove(id); throw err; }
        }
    };
    window.MySWSpaceStore = api;
})();
