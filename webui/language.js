let translations = {};

/**
 * Get a formatted string based on the language key and optional arguments
 * Supported formats: %s, %d, %f, %x, %1$s, %2$d, etc.
 * @param {string} id - The translation key
 * @param {...any} args - Arguments to format into the string
 * @returns {string} - The formatted translation
 */
export function getString(id, ...args) {
    let translation = translations[id] || id;
    if (args.length === 0) return translation;

    let argIndex = 0;
    return translation.replace(/%(?:(\d+)\$)?([%sdfx])/g, (match, index, type) => {
        if (type === '%') return '%';
        if (index) {
            const i = parseInt(index) - 1;
            return args[i] !== undefined ? args[i] : match;
        } else {
            return args[argIndex++] !== undefined ? args[argIndex - 1] : match;
        }
    });
}

function parseTranslationsXML(xmlText) {
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlText, 'text/xml');
    const strings = xmlDoc.getElementsByTagName('string');
    const result = {};

    for (let i = 0; i < strings.length; i++) {
        const string = strings[i];
        const name = string.getAttribute('name');
        result[name] = string.textContent.replace(/\\n/g, '\n');
    }

    return result;
}

function applyTranslations() {
    document.querySelectorAll("[data-i18n]").forEach((el) => {
        const key = el.getAttribute("data-i18n");
        const translation = getString(key);
        if (translation !== key) {
            if (el.hasAttribute("placeholder")) {
                el.setAttribute("placeholder", translation);
            } else if (el.hasAttribute("label")) {
                el.setAttribute("label", translation);
            } else {
                el.textContent = translation;
            }
        }
    });
}

export async function loadTranslations() {
    try {
        const response = await fetch('./locales/strings/zh-CN.xml');
        translations = parseTranslationsXML(await response.text());
    } catch (error) {
        console.error('Error loading translations:', error);
    }
    applyTranslations();
}
