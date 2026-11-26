// ==UserScript==
// @name         Парсер контактов
// @namespace    http://tampermonkey.net
// @version      1.0
// @description  Сбор контактов по ссылкам и импортв в CSV
// @match        http://*/*
// @match        https://*/*
// @grant        GM_xmlhttpRequest
// @grant        GM_openInTab
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_addValueChangeListener
// @grant        GM_removeValueChangeListener
// @grant        window.close
// @connect      *
// @run-at       document-end
// @noframes
// ==/UserScript==

(function () {
    'use strict';

    let tabControl = null;
    const parseTabHash = 'tm_parse_tab=1';
    const parseListenerName = 'tm_parse_lisenter';

    if (location.hash.includes(parseTabHash)) {
        parseContactsFromPage();
        return;
    }
    // --- UI Панель ---
    const panel = document.createElement('div');
    panel.style.cssText = `
        position: fixed;
        top: 16px;
        right: 16px;
        z-index: 999999;
        background: #ffffff;
        color: #222222;
        border: 1px solid #d0d7de;
        border-radius: 8px;
        padding: 12px;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
        font-family: system-ui, -apple-system, sans-serif;
        font-size: 13px;
        width: 280px;
        display: flex;
        flex-direction: column;
        gap: 8px;
    `;

    const title = document.createElement('div');
    title.textContent = 'Парсер контактов по CSV';
    title.style.cssText = 'font-weight: 600; font-size: 14px; color: #222222;';

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.csv,text/csv';
    fileInput.style.display = 'none';

    const fileBtn = document.createElement('button');
    fileBtn.type = 'button';
    fileBtn.textContent = 'Выбрать CSV файл';
    fileBtn.style.cssText = `
        padding: 7px 12px;
        background: #1a73e8;
        color: #ffffff;
        border: none;
        border-radius: 6px;
        cursor: pointer;
        font-size: 13px;
    `;
    fileBtn.onclick = () => fileInput.click();

    const select = document.createElement('select');
    select.disabled = true;
    select.style.cssText = `
        padding: 6px 8px;
        border: 1px solid #d0d7de;
        border-radius: 6px;
        background: #f6f8fa;
        color: #222222;
        font-size: 13px;
        width: auto;
        cursor: pointer;
    `;
    const defaultOption = document.createElement('option');
    defaultOption.textContent = 'Сначала загрузите файл';
    select.appendChild(defaultOption);

    const controlsRow = document.createElement('div');
    controlsRow.style.cssText = 'display: none; gap: 6px;';

    const startBtn = document.createElement('button');
    startBtn.type = 'button';
    startBtn.textContent = 'Запустить парсер';
    startBtn.style.cssText = `
        flex: 1;
        padding: 8px 12px;
        background: #2da44e;
        color: #ffffff;
        border: none;
        border-radius: 6px;
        cursor: pointer;
        font-size: 13px;
        font-weight: 600;
    `;

    const stopBtn = document.createElement('button');
    stopBtn.type = 'button';
    stopBtn.textContent = 'Стоп';
    stopBtn.style.cssText = `
        display: none;
        padding: 8px 14px;
        background: #cf222e;
        color: #ffffff;
        border: none;
        border-radius: 6px;
        cursor: pointer;
        font-size: 13px;
        font-weight: 600;
    `;

    controlsRow.append(startBtn, stopBtn);

    // Блок счётчика обработанных доменов
    const counterBox = document.createElement('div');
    counterBox.style.cssText = `
        display: none;
        background: #f6f8fa;
        border: 1px solid #d0d7de;
        border-radius: 6px;
        padding: 6px 8px;
        font-size: 12px;
        font-weight: 600;
        color: #24292f;
    `;

    const status = document.createElement('div');
    status.style.cssText = 'font-size: 12px; color: #57606a; line-height: 1.4; word-break: break-word;';

    // --- Вспомогательные функции ---

    function parseCSVLine(line, delimiter) {
        const result = [];
        let current = '';
        let inQuotes = false;

        for (let i = 0; i < line.length; i++) {
            const char = line[i];
            if (char === '"') {
                if (inQuotes && line[i + 1] === '"') {
                    current += '"';
                    i++;
                } else {
                    inQuotes = !inQuotes;
                }
            } else if (char === delimiter && !inQuotes) {
                result.push(current.trim());
                current = '';
            } else {
                current += char;
            }
        }
        result.push(current.trim());
        return result;
    }

    function extractDomain(raw) {
        if (!raw) return null;
        let value = String(raw).trim().toLowerCase();
        if (!value) return null;

        if (value.includes('@') && !value.includes('/')) {
            value = value.split('@').pop();
        }
        if (!/^https?:\/\//i.test(value)) {
            value = 'http://' + value;
        }
        try {
            return new URL(value).hostname.replace(/^www\./, '');
        } catch {
            return null;
        }
    }

    function getFormattedDateTime() {
        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
        const time = `${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
        return `${date}_${time}`;
    }

    function downloadCSV(rows) {
        const bom = '\uFEFF';
        const csvContent = rows
            .map(row => row.map(cell => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(';'))
            .join('\n');

        const blob = new Blob([bom + csvContent], {
            type: 'text/csv;charset=utf-8;'
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');

        link.href = url;
        link.download = `Контакты_${getFormattedDateTime()}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }

    function fetchPageHTML(url) {
        return new Promise((resolve) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url: url,
                timeout: 5000,
                onload: (response) => {
                    if (response.status >= 200 && response.status < 400) {
                        resolve(response.responseText || '');
                    } else {
                        resolve('');
                    }
                },
                onerror: () => {
                    resolve('');
                },
                ontimeout: () => {
                    resolve('');
                }
            });
        });
    }``

    function extractContactsFromHTML(html, doc) {
        const phonesSet = [];
        const emailsSet = [];
        if (!html && !doc) return {
            phonesSet,
            emailsSet
        };

        if (!doc) doc = new DOMParser().parseFromString(html, 'text/html');

        doc.querySelectorAll('a[href^="tel:"]').forEach(a => {
            const cleaned = a.getAttribute('href')?.replace(/^tel:/i, '').trim();
            if (cleaned) phonesSet.push(cleaned);
        });

        doc.querySelectorAll('a[href^="mailto:"]').forEach(a => {
            const cleaned = a.getAttribute('href')?.replace(/^mailto:/i, '').trim().toLowerCase();
            if (cleaned && cleaned.includes('@')) emailsSet.push(cleaned);
        });

        const bodyText = doc.body ? doc.body.innerText : html;

        const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
        const foundEmails = bodyText.match(emailRegex) || [];
        foundEmails.forEach(email => {
            const lower = email.toLowerCase();
            if (!/\.(png|jpg|jpeg|gif|svg|webp)$/i.test(lower)) {
                emailsSet.push(lower);
            }
        });

        const phoneRegex = /(?:\+7|8|7|\+\d{1,3})[\s\-()]*(?:\(?\d{3,4}\)?[\s\-()]*)\d{2,3}[\s\-]*\d{2}[\s\-]*\d{2}/g;
        const foundPhones = bodyText.match(phoneRegex) || [];
        foundPhones.forEach(phone => {
            const trimmed = phone.trim();
            const digitsCount = trimmed.replace(/\D/g, '').length;
            if (digitsCount >= 10 && digitsCount <= 15) {
                phonesSet.push(trimmed);
            }
        });

        return {
            phonesSet,
            emailsSet
        };
    }

    function updateCounter(processed, total, withContacts) {
        const percent = total > 0 ? Math.round((processed / total) * 100) : 0;
        counterBox.style.display = 'block';
        counterBox.textContent = `Обработано: ${processed} из ${total} (${percent}%) • С контактами: ${withContacts}`;
    }

    async function parseContactsFromPage() {
        await new Promise((resolve) => {
            setTimeout(() => {
                resolve();
            }, 3000);
        });

        const contants = extractContactsFromHTML(null, document);
        GM_setValue(parseListenerName, contants);

    }

    async function getContactsFromPage(url) {
        return new Promise((resolve) => {
            const listenerId = GM_addValueChangeListener(parseListenerName, (key, oldValue, newValue, remote) => {
                 if (newValue && remote) {
                    GM_removeValueChangeListener(listenerId);
                    GM_deleteValue(parseListenerName);
                    tabControl.close();
                    clearTimeout(timeout);
                    resolve(newValue);
                 }
            });
             const timeout = setTimeout(() => {
                GM_removeValueChangeListener(listenerId);
                GM_deleteValue(parseListenerName);
                tabControl.close();
                resolve({
                    timeout: true,
                });
            }, 6000);
            tabControl  = GM_openInTab(url + '#' + parseTabHash, {
                active: false,
                insert: true,
                setParent: true,
            });
        });
    }

    // --- Состояние парсера ---

    let csvRows = [];
    let csvHeaders = [];
    let uniqueDomains = [];
    let isRunning = false;
    let shouldStop = false;

    async function scrapeDomainContacts(domain) {
        GM_deleteValue(parseListenerName);

        await new Promise((resolve) => {
            setTimeout(() => {
                resolve();
            }, 500);
        });

        const allPhones = new Set();
        const allEmails = new Set();
        let protocol = 'http';

        status.textContent = `Текущий: ${domain}`;
        
        if (shouldStop) return null;

        let mainContacts = await getContactsFromPage(`${protocol}://${domain}`);

        if (mainContacts && mainContacts.error) {
            protocol = 'http';
            mainContacts = await getContactsFromPage(`${protocol}://${domain}`);
        }

        if (!mainContacts || mainContacts.timeout) {
            return {
                phones: [],
                emails: []
            };
        }

        mainContacts.phonesSet.forEach(p => allPhones.add(p));
        mainContacts.emailsSet.forEach(e => allEmails.add(e));

        const contactPaths = ['/contacts', '/kontakty', '/contact', '/contacts.html'];

        for (const path of contactPaths) {
            if (shouldStop) break;
            if (allPhones.size > 0 && allEmails.size > 0) break;

            status.textContent = `Текущий: ${domain}${path}`;
            const subContacts = await getContactsFromPage(`${protocol}://${domain}${path}`);

            if (subContacts && !subContacts.timeout) {
                subContacts.phonesSet.forEach(p => allPhones.add(p));
                subContacts.emailsSet.forEach(e => allEmails.add(e));
            }
        }

        return {
            phones: Array.from(allPhones),
            emails: Array.from(allEmails)
        };
    }

    function processSelectedColumn() {
        if (select.value === '') return;
        const colIndex = Number(select.value);
        if (Number.isNaN(colIndex) || !csvRows.length) return;
        const domainsSet = new Set();
        csvRows.forEach(row => {
            const domain = extractDomain(row[colIndex]);
            if (domain && domain.includes('.')) {
                domainsSet.add(domain);
            }
        });
        uniqueDomains = Array.from(domainsSet);
        counterBox.style.display = 'none';
        status.textContent = `Уникальных доменов: ${uniqueDomains.length}`;
        controlsRow.style.display = uniqueDomains.length > 0 ? 'flex' : 'none';
    }
    fileInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (event) => {
            const text = event.target.result.replace(/^\uFEFF/, '');
            const lines = text.split(/\r?\n/).filter(line => line.trim() !== '');
            if (lines.length === 0) {
                status.textContent = 'Ошибка: файл пуст';
                return;
            }
            const firstLine = lines[0];
            const delimiter = (firstLine.split(';').length > firstLine.split(',').length) ? ';' : ',';
            csvHeaders = parseCSVLine(firstLine, delimiter);
            csvRows = lines.slice(1).map(line => parseCSVLine(line, delimiter));
            select.innerHTML = '';
            const placeholder = document.createElement('option');
            placeholder.value = '';
            placeholder.textContent = '-- Выберите колонку --';
            placeholder.disabled = true;
            placeholder.selected = true;
            select.appendChild(placeholder);
            csvHeaders.forEach((header, index) => {
                const option = document.createElement('option');
                option.value = String(index);
                option.textContent = header || `Колонка ${index + 1}`;
                option.style.color = '#222222';
                option.style.background = '#ffffff';
                select.appendChild(option);
            });
            select.disabled = false;
            select.style.background = '#ffffff';
            uniqueDomains = [];
            controlsRow.style.display = 'none';
            counterBox.style.display = 'none';
            status.textContent = `Загружено строк: ${csvRows.length}.Выберите колонку.`;
            fileInput.value = '';
        };
        reader.readAsText(file, 'UTF-8');
    });
    select.addEventListener('change', processSelectedColumn);
    stopBtn.addEventListener('click', () => {
        if (!isRunning) return;
        shouldStop = true;
        stopBtn.disabled = true;
        stopBtn.textContent = 'Остановка...';
        status.textContent = 'Остановка после текущего запроса...';
    });
    startBtn.addEventListener('click', async () => {
        if (isRunning || uniqueDomains.length === 0) return;
        isRunning = true;
        shouldStop = false;
        startBtn.disabled = true;
        startBtn.style.background = '#8c959f';
        stopBtn.style.display = 'block';
        stopBtn.disabled = false;
        stopBtn.textContent = 'Стоп';
        select.disabled = true;
        fileBtn.disabled = true;
        const resultRows = [
            ['url', 'phone', 'email']
        ];
        let withContactsCount = 0;
        updateCounter(0, uniqueDomains.length, 0);
        for (let i = 0; i < uniqueDomains.length; i++) {
            if (shouldStop) break;
            const domain = uniqueDomains[i];
            const contacts = await scrapeDomainContacts(domain);
            if (contacts) {
                if (contacts.phones.length > 0 || contacts.emails.length > 0) {
                    withContactsCount++;
                }
                resultRows.push([
                    domain,
                    contacts.phones.join(', '),
                    contacts.emails.join(', ')
                ]);
                updateCounter(resultRows.length - 1, uniqueDomains.length, withContactsCount);
            }
        }
        const processedCount = resultRows.length - 1;
        if (processedCount > 0) {
            downloadCSV(resultRows);
        }
        status.textContent = shouldStop ?
            'Парсинг прерван, собранные данные скачаны.' :
            'Парсинг завершён, итоговый файл скачан.';
        isRunning = false;
        shouldStop = false;
        startBtn.disabled = false;
        startBtn.style.background = '#2da44e';
        stopBtn.style.display = 'none';
        select.disabled = false;
        fileBtn.disabled = false;
    });
    panel.append(title, fileInput, fileBtn, select, controlsRow, counterBox, status);
    document.body.appendChild(panel);
})();