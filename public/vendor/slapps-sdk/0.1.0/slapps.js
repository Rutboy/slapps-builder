/*! slapps sdk | MIT | see LICENSE */
(() => {
"use strict";
const SDK_VERSION = "0.1.0";
const PROTOCOL_VERSION = 1;
const RPC_TIMEOUT_MS = 10_000;
const MAX_VALUE_BYTES = 256 * 1024;
const MAX_REQUEST_BYTES = MAX_VALUE_BYTES + 2048;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const MAX_PENDING = 16;
const ERROR_CODES = [
    "SDK_UNAVAILABLE", "UNSUPPORTED_VERSION", "INVALID_KEY", "INVALID_VALUE",
    "QUOTA_EXCEEDED", "STORAGE_UNAVAILABLE", "SESSION_EXPIRED", "TIMEOUT",
    "INTERNAL_ERROR", "UNKNOWN_METHOD", "INVALID_REQUEST", "RATE_LIMITED",
];
class SlappsError extends Error {
    code;
    constructor(code, message = code) {
        super(message);
        this.code = code;
        this.name = "SlappsError";
    }
}
function errorCode(value) {
    return typeof value === "string" && ERROR_CODES.some((code) => value === code);
}
function validKey(key) {
    return typeof key === "string" && key.length > 0 && [...key].length <= 128 &&
        !/[\p{Cc}\p{Cs}]/u.test(key);
}
function checkKey(key) {
    if (!validKey(key))
        throw new SlappsError("INVALID_KEY");
}
function isJson(value, seen = new Set(), depth = 0) {
    if (depth > 64)
        return false;
    if (value === null || typeof value === "string" || typeof value === "boolean")
        return true;
    if (typeof value === "number")
        return Number.isFinite(value);
    if (typeof value !== "object" || seen.has(value))
        return false;
    const array = Array.isArray(value);
    const prototype = Object.getPrototypeOf(value);
    if (!array && prototype !== Object.prototype && prototype !== null)
        return false;
    const keys = Reflect.ownKeys(value);
    if (array && keys.length !== value.length + 1)
        return false;
    seen.add(value);
    const valid = keys.every((key) => {
        if (array && key === "length")
            return true;
        if (typeof key !== "string")
            return false;
        if (array && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= value.length))
            return false;
        const field = Object.getOwnPropertyDescriptor(value, key);
        return field?.enumerable === true && "value" in field &&
            isJson(field.value, seen, depth + 1);
    });
    seen.delete(value);
    return valid;
}
function encodeValue(value) {
    try {
        if (!isJson(value))
            throw new SlappsError("INVALID_VALUE");
        const text = JSON.stringify(value);
        if (new TextEncoder().encode(text).length > MAX_VALUE_BYTES) {
            throw new SlappsError("QUOTA_EXCEEDED");
        }
        return JSON.parse(text);
    }
    catch (error) {
        if (error instanceof SlappsError)
            throw error;
        throw new SlappsError("INVALID_VALUE");
    }
}
function object(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? value : undefined;
}
function validResult(method, result) {
    switch (method) {
        case "storage.set":
        case "storage.remove":
            return result === true;
        case "storage.get": {
            const row = object(result);
            return row?.found === false || (row?.found === true && isJson(row.value));
        }
        case "storage.keys":
            return Array.isArray(result) && result.every(validKey);
        case "runtime.getInfo": {
            const info = object(result);
            return typeof info?.hostVersion === "string" &&
                /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(info.hostVersion) &&
                Array.isArray(info.capabilities) && info.capabilities.every((name) => name === "storage") &&
                (info.state === "ready" || info.state === "unavailable");
        }
    }
}
function createSlapps({ timeoutMs = RPC_TIMEOUT_MS } = {}) {
    let port;
    let accepted = false;
    let active = false;
    let failure;
    let id = 0;
    let queued = 0;
    let handshakeTimer;
    const pending = new Map();
    const ready = Promise.withResolvers();
    // The host may close before the app makes its first call.
    void ready.promise.catch(() => undefined);
    function close(code = "SESSION_EXPIRED") {
        if (failure)
            return;
        failure = new SlappsError(code);
        clearTimeout(handshakeTimer);
        port?.close();
        ready.reject(failure);
        for (const entry of pending.values()) {
            clearTimeout(entry.timer);
            entry.reject(failure);
        }
        pending.clear();
    }
    function receive(data) {
        if (failure)
            return;
        let message;
        if (typeof data === "string" && data.length <= MAX_RESPONSE_BYTES &&
            new TextEncoder().encode(data).length <= MAX_RESPONSE_BYTES) {
            try {
                message = object(JSON.parse(data));
            }
            catch { /* malformed response */ }
        }
        if (message?.type === "closed" && errorCode(message.code)) {
            close(message.code);
            return;
        }
        if (!active && message?.type === "connected") {
            if (message.version !== PROTOCOL_VERSION)
                return close("UNSUPPORTED_VERSION");
            active = true;
            clearTimeout(handshakeTimer);
            ready.resolve();
            return;
        }
        if (!active || message?.type !== "response" || !Number.isSafeInteger(message.id)) {
            close("INTERNAL_ERROR");
            return;
        }
        const entry = pending.get(message.id);
        if (!entry)
            return;
        pending.delete(message.id);
        clearTimeout(entry.timer);
        if (message.ok === true && validResult(entry.method, message.result)) {
            entry.resolve(message.result);
        }
        else {
            const code = object(message.error)?.code;
            entry.reject(new SlappsError(message.ok === false && errorCode(code) ? code : "INTERNAL_ERROR"));
        }
    }
    function acceptPort(next, version) {
        if (accepted || failure) {
            next.close();
            return;
        }
        accepted = true;
        port = next;
        if (version !== PROTOCOL_VERSION)
            return close("UNSUPPORTED_VERSION");
        port.onmessage = (event) => receive(event.data);
        port.onmessageerror = () => close("INTERNAL_ERROR");
        port.addEventListener("close", () => close("SESSION_EXPIRED"));
        if (!handshakeTimer)
            handshakeTimer = setTimeout(() => close("TIMEOUT"), timeoutMs);
    }
    async function request(method, args) {
        if (failure)
            throw failure;
        if (pending.size + queued >= MAX_PENDING)
            throw new SlappsError("RATE_LIMITED");
        if (!active && !handshakeTimer) {
            handshakeTimer = setTimeout(() => close(port ? "TIMEOUT" : "SDK_UNAVAILABLE"), timeoutMs);
        }
        queued++;
        try {
            await ready.promise;
        }
        finally {
            queued--;
        }
        if (failure)
            throw failure;
        const requestId = ++id;
        const data = JSON.stringify({ type: "request", id: requestId, method, args });
        if (new TextEncoder().encode(data).length > MAX_REQUEST_BYTES) {
            throw new SlappsError("QUOTA_EXCEEDED");
        }
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                pending.delete(requestId);
                reject(new SlappsError("TIMEOUT"));
            }, timeoutMs);
            pending.set(requestId, { method, timer, reject, resolve: (value) => resolve(value) });
            try {
                port.postMessage(data);
            }
            catch {
                close("SESSION_EXPIRED");
            }
        });
    }
    const client = {
        storage: {
            async set(key, value) {
                checkKey(key);
                await request("storage.set", [key, encodeValue(value)]);
            },
            async get(key) {
                checkKey(key);
                const row = await request("storage.get", [key]);
                return row.found ? row.value : undefined;
            },
            async remove(key) {
                checkKey(key);
                await request("storage.remove", [key]);
            },
            keys: () => request("storage.keys", []),
        },
        runtime: {
            async getInfo() {
                const { hostVersion, capabilities, state } = await request("runtime.getInfo", []);
                return { hostVersion, capabilities, state, sdkVersion: SDK_VERSION, protocolVersion: PROTOCOL_VERSION };
            },
        },
    };
    return { client, acceptPort, close };
}
function createWindowSlapps() {
    const { client, acceptPort, close } = createSlapps();
    if (typeof window === "undefined" || window.parent === window) {
        close("SDK_UNAVAILABLE");
        return client;
    }
    function connect(event) {
        if (event.source !== window.parent || event.data?.type !== "slapps:connect" ||
            event.ports.length !== 1)
            return;
        window.removeEventListener("message", connect);
        acceptPort(event.ports[0], event.data.version);
    }
    window.addEventListener("message", connect);
    window.addEventListener("pagehide", () => {
        window.removeEventListener("message", connect);
        close();
    }, { once: true });
    return client;
}
const slapps = createWindowSlapps();
globalThis.slapps = slapps;
})();
