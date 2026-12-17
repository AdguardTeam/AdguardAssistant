/* global QUnit */
import IframeController from '../src/iframe';
import SelectorMenuController from '../src/controllers/selectorMenuController';
import SliderMenuController from '../src/controllers/sliderMenuController';
import BlockPreviewController from '../src/controllers/blockPreviewController';
import sliderWidget from '../src/slider-widget';
import adguardRulesConstructor from '../src/adguard-rules-constructor';
import selector from '../src/adguard-selector';
import protectedApi from '../src/protectedApi';
import ioc from '../src/ioc';
import settings from '../src/settings';
import uiUtils from '../src/utils/ui-utils';
import { localizeDocument } from '../src/localization';
import { CSS, HTML } from '../src/inline-resources';

const { test, module } = QUnit;

/**
 * Creates a dialog iframe directly in the test fixture.
 *
 * @param {string} view Dialog template.
 * @param {boolean} [includeStyles] Whether to include the dialog styles.
 * @returns {Promise<HTMLIFrameElement>} Loaded dialog iframe.
 */
const createDialogFrame = (view, includeStyles = true) => new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.className = selector.ignoreClassName();
    frame.addEventListener('load', () => {
        if (includeStyles) {
            const styles = frame.contentDocument.createElement('style');
            styles.textContent = CSS.common + CSS.button + CSS.iframe;
            frame.contentDocument.head.appendChild(styles);
        }
        frame.contentDocument.body.appendChild(protectedApi.createElement(view));
        resolve(frame);
    }, { once: true });
    document.getElementById('qunit-fixture').appendChild(frame);
});

/**
 * Creates a detached document with a dialog template.
 *
 * @param {string} view Dialog template.
 * @returns {Document} Template document.
 */
const createTemplateDocument = (view) => {
    const templateDocument = document.implementation.createHTMLDocument('');
    templateDocument.body.appendChild(protectedApi.createElement(view));
    return templateDocument;
};

/**
 * Removes an assistant style element.
 *
 * @param {string} id Style element id.
 */
const removeSheet = (id) => {
    const element = document.getElementById(id);
    if (element) {
        element.remove();
    }
};

/**
 * Shows a real desktop view and retains access to its closed shadow root.
 *
 * @param {string} method Iframe controller method to invoke.
 * @param {Array} [args] Arguments for the controller method.
 * @returns {Promise<Object>} Controller, iframe, and closed root.
 */
const showDesktopView = async (method, args = []) => {
    let closedRoot = null;
    const originalAttachClosedShadowRoot = protectedApi.attachClosedShadowRoot;
    protectedApi.attachClosedShadowRoot = (element) => {
        closedRoot = originalAttachClosedShadowRoot(element);
        return closedRoot;
    };

    const ctrl = IframeController();
    ioc.register('iframeController', ctrl);
    ioc.register('addRule', () => {});
    const shown = new Promise((resolve) => {
        ctrl.onShowMenuItem.attach(resolve);
    });

    try {
        ctrl[method](...args);
        await shown;
    } finally {
        protectedApi.attachClosedShadowRoot = originalAttachClosedShadowRoot;
    }

    return {
        ctrl,
        closedRoot,
        frame: closedRoot.querySelector('iframe'),
    };
};

/**
 * Removes a real desktop dialog and its global picker styles.
 *
 * @param {Object} ctrl Desktop iframe controller.
 */
const cleanupDesktopView = (ctrl) => {
    ctrl.removeIframe();
    removeSheet('adg-styles-selector');
    selector.close();
};

/**
 * Dispatches a mouse drag sequence.
 *
 * @param {HTMLIFrameElement} frame Dialog iframe.
 * @param {Element} target Drag start target.
 * @param {number} startX Initial screen x coordinate.
 * @param {number} startY Initial screen y coordinate.
 */
const dragWithMouse = (frame, target, startX, startY) => {
    const win = frame.contentWindow;
    target.dispatchEvent(new win.MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        screenX: startX,
        screenY: startY,
        button: 0,
    }));
    frame.contentDocument.dispatchEvent(new win.MouseEvent('mousemove', {
        bubbles: true,
        cancelable: true,
        screenX: startX + 40,
        screenY: startY + 30,
    }));
    frame.contentDocument.dispatchEvent(new win.MouseEvent('mouseup', {
        bubbles: true,
        cancelable: true,
    }));
};

/**
 * Dispatches a touch drag sequence.
 *
 * @param {HTMLIFrameElement} frame Dialog iframe.
 * @param {Element} target Drag start target.
 * @param {number} startX Initial screen x coordinate.
 * @param {number} startY Initial screen y coordinate.
 */
const dragWithTouch = (frame, target, startX, startY) => {
    const createTouchEvent = (type, x, y) => {
        const event = new frame.contentWindow.Event(type, {
            bubbles: true,
            cancelable: true,
        });
        Object.defineProperty(event, 'targetTouches', {
            value: [{ screenX: x, screenY: y }],
        });
        return event;
    };

    target.dispatchEvent(createTouchEvent('touchstart', startX, startY));
    frame.contentDocument.dispatchEvent(createTouchEvent('touchmove', startX + 40, startY + 30));
    frame.contentDocument.dispatchEvent(createTouchEvent('touchend', startX + 40, startY + 30));
};

/**
 * Invokes a Choose control with a recording controller stub.
 *
 * @param {Object} assert QUnit assertion object.
 * @param {string} controlSelector Control to invoke.
 * @param {boolean} addSecondaryDecoy Whether to add an unbound secondary button.
 */
const exerciseChooseControl = async (assert, controlSelector, addSecondaryDecoy) => {
    const frame = await createDialogFrame(HTML.selector_menu, false);
    const calls = { remove: 0, rule: 0 };
    const iframeStub = {
        onCloseMenu: { attach() {} },
        removeIframe() {
            calls.remove += 1;
        },
        blockElement() {
            calls.rule += 1;
        },
        showSliderMenu() {
            calls.rule += 1;
        },
    };
    const controller = SelectorMenuController(iframeStub);

    try {
        let decoy = null;
        if (addSecondaryDecoy) {
            decoy = frame.contentDocument.createElement('button');
            decoy.type = 'button';
            decoy.className = 'btn btn-default';
            frame.contentDocument.querySelector('.foot').appendChild(decoy);
        }
        controller.init(frame);
        if (decoy) {
            decoy.click();
            assert.strictEqual(calls.remove, 0, 'Unassigned secondary buttons do not close Choose');
        }

        frame.contentDocument.querySelector(controlSelector).click();
        assert.strictEqual(calls.remove, 1, `${controlSelector} closes once`);
        assert.strictEqual(calls.rule, 0, `${controlSelector} does not save a rule`);
    } finally {
        selector.close();
        frame.remove();
    }
};

/**
 * Creates an Adjust controller with a recording iframe-controller stub.
 *
 * @param {Object} [config] Fixture configuration.
 * @param {Element} [config.currentElement] Element restored from Preview.
 * @param {Object} [config.options] Saved adjustment options.
 * @param {string} [config.path] Saved rule text.
 * @param {boolean} [config.singleNode] Whether to use a node without slider siblings.
 * @param {boolean} [config.includeStyles] Whether to include the dialog styles.
 * @param {string} [config.referenceUrl] Reference address offered by the selected element.
 * @returns {Promise<Object>} Adjust fixture and recording stub.
 */
const createSliderHarness = async ({
    currentElement,
    options,
    path,
    singleNode = false,
    includeStyles = false,
    referenceUrl,
} = {}) => {
    const frame = await createDialogFrame(HTML.slider_menu, includeStyles);
    const element = document.createElement(referenceUrl ? 'img' : 'div');
    element.className = 'banner';
    if (referenceUrl) {
        element.setAttribute('src', referenceUrl);
    }
    const parent = singleNode ? document.body : document.getElementById('qunit-fixture');
    parent.appendChild(element);

    const calls = {
        advanced: 0,
        choose: 0,
        normal: 0,
        preview: [],
        remove: 0,
        resize: 0,
        rule: [],
    };
    const iframeStub = {
        blockElement(...args) {
            calls.rule.push(args);
        },
        removeIframe() {
            calls.remove += 1;
        },
        resizeIframe() {
            calls.resize += 1;
        },
        resizeSliderMenuToAdvanced() {
            calls.advanced += 1;
        },
        resizeSliderMenuToNormal() {
            calls.normal += 1;
        },
        showBlockPreview(...args) {
            calls.preview.push(args);
        },
        showSelectorMenu() {
            calls.choose += 1;
        },
    };
    const controller = SliderMenuController(() => {}, iframeStub);

    selector.init(() => {});
    controller.init(frame, {
        currentElement,
        element,
        options,
        path,
    });

    return {
        calls,
        controller,
        element,
        frame,
        cleanup() {
            selector.close();
            element.remove();
            frame.remove();
            removeSheet('adg-styles-selector');
        },
    };
};

/**
 * Replaces an own property and returns its restoration function.
 *
 * @param {Object} object Property owner.
 * @param {string} key Property name.
 * @param {*} value Temporary value.
 * @returns {Function} Restoration function.
 */
const replaceOwnProperty = (object, key, value) => {
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    Object.defineProperty(object, key, {
        configurable: true,
        writable: true,
        value,
    });

    return () => {
        if (descriptor) {
            Object.defineProperty(object, key, descriptor);
        } else {
            Reflect.deleteProperty(object, key);
        }
    };
};

/**
 * Waits for the slider's scheduled visual update.
 *
 * @returns {Promise<number>} Animation frame timestamp.
 */
const waitForAnimationFrame = () => new Promise((resolve) => {
    requestAnimationFrame(resolve);
});

/**
 * Replaces frame timers with synchronous recording stubs.
 *
 * @param {HTMLIFrameElement} frame Dialog iframe.
 * @returns {Object} Recorded timers and restoration function.
 */
const stubFrameTimers = (frame) => {
    const win = frame.contentWindow;
    const scheduled = [];
    const cleared = [];
    let nextId = 1;
    const restoreSetTimeout = replaceOwnProperty(win, 'setTimeout', (callback, delay) => {
        const id = nextId;
        nextId += 1;
        scheduled.push({ callback, delay, id });
        return id;
    });
    const restoreClearTimeout = replaceOwnProperty(win, 'clearTimeout', (id) => {
        cleared.push(id);
    });

    return {
        cleared,
        scheduled,
        restore() {
            restoreSetTimeout();
            restoreClearTimeout();
        },
    };
};

module('desktop blocking UI');

test('header dragging starts only outside navigation controls', async (assert) => {
    const frame = await createDialogFrame(HTML.selector_menu);
    const calls = { close: 0, navigation: 0 };
    const controller = SelectorMenuController({
        onCloseMenu: { attach() {} },
        removeIframe() {
            calls.close += 1;
        },
        showSliderMenu() {
            calls.navigation += 1;
        },
    });

    try {
        frame.style.position = 'fixed';
        frame.style.left = '100px';
        frame.style.top = '100px';
        controller.init(frame);
        const header = frame.contentDocument.querySelector('.head');
        const close = frame.contentDocument.querySelector('.main_close');
        assert.strictEqual(close.parentElement, header, 'Close is inside the draggable header');
        uiUtils.makeIframeDraggable(frame, header);

        dragWithMouse(frame, header, 200, 200);
        assert.notStrictEqual(frame.style.left, '100px', 'Dragging the heading changes the horizontal position');
        assert.notStrictEqual(frame.style.top, '100px', 'Dragging the heading changes the vertical position');

        const position = { left: frame.style.left, top: frame.style.top };
        dragWithMouse(frame, close, 200, 200);
        assert.strictEqual(frame.style.left, position.left, 'Close does not start a horizontal mouse drag');
        assert.strictEqual(frame.style.top, position.top, 'Close does not start a vertical mouse drag');

        dragWithTouch(frame, close, 200, 200);
        assert.strictEqual(frame.style.left, position.left, 'Close does not start a horizontal touch drag');
        assert.strictEqual(frame.style.top, position.top, 'Close does not start a vertical touch drag');
        assert.strictEqual(calls.close, 0, 'Dragging does not activate Close');
        assert.strictEqual(calls.navigation, 0, 'Dragging does not activate navigation');
    } finally {
        selector.close();
        frame.remove();
    }
});

test('localizeDocument translates text and accessible names', (assert) => {
    const doc = createTemplateDocument(HTML.selector_menu);

    localizeDocument(doc);

    const close = doc.querySelector('.main_close');
    assert.strictEqual(
        doc.querySelector('[i18n="assistant_select_element_title"]').textContent,
        'Click an element you want to block',
        'The title is localized',
    );
    assert.strictEqual(
        doc.querySelector('[i18n="assistant_select_element_hint"]').textContent,
        'AdGuard will create a user rule for it',
        'The hint is localized',
    );
    assert.strictEqual(close.getAttribute('title'), 'Close', 'Close has a localized title');
    assert.strictEqual(close.getAttribute('aria-label'), 'Close', 'Close has a localized accessible name');

    const sliderDocument = createTemplateDocument(HTML.slider_menu);
    localizeDocument(sliderDocument);
    assert.strictEqual(
        sliderDocument.getElementById('filter-rule').getAttribute('aria-label'),
        'Blocking rule',
        'The rule field has a localized accessible name',
    );
});

test('choose cancel and close exit without saving', async (assert) => {
    await exerciseChooseControl(assert, '#cancel-select-mode', true);
    await exerciseChooseControl(assert, '.main_close', false);
});

test('desktop dialog is labelled and receives focus when a view opens', async (assert) => {
    const { ctrl, frame } = await showDesktopView('showSelectorMenu');

    try {
        const doc = frame.contentDocument;
        const main = doc.querySelector('.main');
        const heading = doc.querySelector('.head_title');

        assert.strictEqual(main.getAttribute('role'), 'dialog', 'The view is a dialog');
        assert.strictEqual(main.getAttribute('aria-modal'), 'true', 'The dialog is modal');
        assert.strictEqual(main.getAttribute('tabindex'), '-1', 'The dialog container can receive focus');
        assert.ok(heading.id, 'The heading has an id for the dialog label');
        assert.strictEqual(main.getAttribute('aria-labelledby'), heading.id, 'The dialog is labelled by its heading');
        assert.strictEqual(heading.textContent, 'Click an element you want to block', 'The label text is localized');
        assert.strictEqual(doc.activeElement, main, 'Focus moves into the dialog when the view opens');
    } finally {
        cleanupDesktopView(ctrl);
    }
});

test('advanced starts collapsed and toggles without changing rule options', async (assert) => {
    const harness = await createSliderHarness({
        singleNode: true,
        options: {
            isAdvancedSettingsOpen: false,
            isBlockOneDomain: true,
            sliderValue: 1,
        },
    });

    try {
        const { calls, frame } = harness;
        const doc = frame.contentDocument;
        const main = doc.querySelector('.main');
        const toggle = doc.getElementById('ExtendedSettingsText');
        const advanced = doc.getElementById('advanced-settings');
        const readRuleOptions = () => ({
            blockByUrl: doc.getElementById('block-by-url-checkbox').checked,
            blockSimilar: doc.getElementById('block-similar-checkbox').checked,
            oneDomain: doc.getElementById('one-domain-checkbox').checked,
            rule: doc.getElementById('filter-rule').value,
            sliderValue: sliderWidget.getValue(),
        });
        const initialOptions = readRuleOptions();

        assert.strictEqual(toggle.tagName, 'BUTTON', 'Advanced settings uses a native button');
        assert.strictEqual(toggle.getAttribute('aria-controls'), 'advanced-settings', 'The toggle controls Advanced');
        assert.strictEqual(
            toggle.getAttribute('aria-expanded'),
            'false',
            'Advanced starts collapsed to assistive technology',
        );
        assert.notOk(advanced.classList.contains('open'), 'Advanced starts without the open class');
        assert.notOk(toggle.classList.contains('active'), 'The toggle starts inactive');
        assert.notOk(main.classList.contains('main--advanced-open'), 'The main element starts collapsed');
        assert.strictEqual(calls.normal, 1, 'The initial collapsed state synchronizes one normal-size resize');
        assert.strictEqual(calls.advanced, 0, 'The initial state does not resize to Advanced');
        assert.strictEqual(doc.getElementById('slider').style.display, 'none', 'An unavailable slider stays hidden');
        assert.strictEqual(
            doc.querySelectorAll('.adg-slide_tick').length,
            12,
            'A degenerate range still has twelve segments',
        );

        toggle.click();

        assert.ok(advanced.classList.contains('open'), 'The first toggle opens Advanced');
        assert.ok(toggle.classList.contains('active'), 'The first toggle activates the control');
        assert.ok(main.classList.contains('main--advanced-open'), 'The first toggle marks the main element expanded');
        assert.strictEqual(toggle.getAttribute('aria-expanded'), 'true', 'The expanded state is exposed');
        assert.strictEqual(calls.advanced, 1, 'Opening Advanced resizes once');
        assert.deepEqual(readRuleOptions(), initialOptions, 'Opening Advanced preserves every rule option');

        toggle.click();

        assert.notOk(advanced.classList.contains('open'), 'The second toggle collapses Advanced');
        assert.notOk(toggle.classList.contains('active'), 'The second toggle deactivates the control');
        assert.notOk(
            main.classList.contains('main--advanced-open'),
            'The second toggle clears the main expanded class',
        );
        assert.strictEqual(toggle.getAttribute('aria-expanded'), 'false', 'The collapsed state is exposed');
        assert.strictEqual(calls.normal, 2, 'Collapsing Advanced performs the second normal-size resize');
        assert.deepEqual(readRuleOptions(), initialOptions, 'Collapsing Advanced preserves every rule option');
    } finally {
        harness.cleanup();
    }
});

test('preview return with path and collapsed options stays collapsed', async (assert) => {
    const path = 'example.com##.saved-rule';
    const harness = await createSliderHarness({
        path,
        options: { isAdvancedSettingsOpen: false },
    });

    try {
        const { calls, frame } = harness;
        const doc = frame.contentDocument;
        const toggle = doc.getElementById('ExtendedSettingsText');

        assert.strictEqual(doc.getElementById('filter-rule').value, path, 'The saved rule text is restored');
        assert.notOk(
            doc.getElementById('advanced-settings').classList.contains('open'),
            'The path does not open Advanced',
        );
        assert.notOk(toggle.classList.contains('active'), 'The toggle stays inactive');
        assert.notOk(
            doc.querySelector('.main').classList.contains('main--advanced-open'),
            'The main element stays collapsed',
        );
        assert.strictEqual(toggle.getAttribute('aria-expanded'), 'false', 'The collapsed state is exposed');
        assert.strictEqual(calls.normal, 1, 'Collapsed Preview return performs one normal-size resize');
        assert.strictEqual(calls.advanced, 0, 'Collapsed Preview return never expands');
    } finally {
        harness.cleanup();
    }
});

test('preview return with path and expanded options restores expanded state', async (assert) => {
    const path = 'example.com##.saved-rule';
    const harness = await createSliderHarness({
        path,
        options: { isAdvancedSettingsOpen: true },
    });

    try {
        const { calls, frame } = harness;
        const doc = frame.contentDocument;
        const toggle = doc.getElementById('ExtendedSettingsText');

        assert.strictEqual(doc.getElementById('filter-rule').value, path, 'The saved rule text is restored');
        assert.ok(
            doc.getElementById('advanced-settings').classList.contains('open'),
            'The saved expanded state is restored',
        );
        assert.ok(toggle.classList.contains('active'), 'The toggle is active');
        assert.ok(doc.querySelector('.main').classList.contains('main--advanced-open'), 'The main element is expanded');
        assert.strictEqual(toggle.getAttribute('aria-expanded'), 'true', 'The expanded state is exposed');
        assert.strictEqual(calls.advanced, 1, 'Expanded Preview return synchronizes one expanded resize');
        assert.strictEqual(calls.normal, 0, 'Expanded Preview return does not toggle back to normal');
    } finally {
        harness.cleanup();
    }
});

test('adjust back returns to choose without saving', async (assert) => {
    const harness = await createSliderHarness();

    try {
        const back = harness.frame.contentDocument.getElementById('adg-back');
        assert.ok(back, 'Back exists in Adjust');
        if (back) {
            back.click();
        }

        assert.strictEqual(harness.calls.choose, 1, 'Back opens Choose once');
        assert.strictEqual(harness.calls.rule.length, 0, 'Back does not call the rule-saving boundary');
        assert.strictEqual(harness.calls.preview.length, 0, 'Back does not enter Preview');
    } finally {
        harness.cleanup();
    }
});

test('adjust back reinitializes selection once without duplicate listeners or placeholders', async (assert) => {
    const fixture = document.getElementById('qunit-fixture');
    const chooseFrame = await createDialogFrame(HTML.selector_menu, false);
    const adjustFrame = await createDialogFrame(HTML.slider_menu, false);
    const target = document.createElement('iframe');
    target.title = 'Selection target';
    target.style.width = '120px';
    target.style.height = '80px';
    fixture.appendChild(target);
    const selectedElement = document.createElement('div');
    selectedElement.className = 'banner';
    fixture.appendChild(selectedElement);

    const calls = {
        closeMenuAttachments: 0,
        rule: 0,
        slider: 0,
    };
    let selectorController = null;
    const iframeStub = {
        onCloseMenu: {
            attach() {
                calls.closeMenuAttachments += 1;
            },
        },
        blockElement() {
            calls.rule += 1;
        },
        removeIframe() {},
        resizeIframe() {},
        resizeSliderMenuToAdvanced() {},
        resizeSliderMenuToNormal() {},
        showBlockPreview() {},
        showSelectorMenu() {
            selectorController.startSelector();
        },
        showSliderMenu() {
            calls.slider += 1;
        },
    };
    selectorController = SelectorMenuController(iframeStub);
    const adjustController = SliderMenuController(() => {
        calls.rule += 1;
    }, iframeStub);

    try {
        assert.strictEqual(calls.closeMenuAttachments, 0, 'Choose does not register duplicate close listeners');
        selectorController.init(chooseFrame);

        let placeholders = document.querySelectorAll('[id^="adguard-placeholder"]');
        assert.strictEqual(placeholders.length, 1, 'The first initialization has one active iframe placeholder');
        placeholders[0].click();
        assert.strictEqual(calls.slider, 1, 'The first selection opens Adjust once');
        assert.strictEqual(target.parentNode, fixture, 'Selection cleanup restores the original iframe');

        adjustController.init(adjustFrame, { element: selectedElement });
        const back = adjustFrame.contentDocument.getElementById('adg-back');
        assert.ok(back, 'Back exists in Adjust');
        if (back) {
            back.click();

            placeholders = document.querySelectorAll('[id^="adguard-placeholder"]');
            assert.strictEqual(placeholders.length, 1, 'Back leaves one active iframe placeholder');
            placeholders[0].click();
            assert.strictEqual(calls.slider, 2, 'The second selection opens Adjust once');
            assert.strictEqual(target.parentNode, fixture, 'The second cleanup restores the original iframe');
            assert.strictEqual(
                document.querySelectorAll('[id^="adguard-placeholder"]').length,
                0,
                'Selection cleanup leaves no duplicate placeholders',
            );
        }
        assert.strictEqual(calls.rule, 0, 'Reselection never saves a rule');
        assert.strictEqual(calls.closeMenuAttachments, 0, 'Back does not add a close listener');
    } finally {
        selector.close();
        chooseFrame.remove();
        adjustFrame.remove();
        target.remove();
        selectedElement.remove();
        removeSheet('adg-styles-selector');
    }
});

test('adjust back and close expose localized accessible names', (assert) => {
    const doc = createTemplateDocument(HTML.slider_menu);
    localizeDocument(doc);

    const back = doc.getElementById('adg-back');
    const close = doc.querySelector('.main_close');
    assert.ok(back, 'Back exists');
    assert.strictEqual(back && back.getAttribute('title'), 'Back', 'Back has a localized title');
    assert.strictEqual(back && back.getAttribute('aria-label'), 'Back', 'Back has a localized accessible name');
    assert.strictEqual(close.getAttribute('title'), 'Close', 'Close has a localized title');
    assert.strictEqual(close.getAttribute('aria-label'), 'Close', 'Close has a localized accessible name');
});

test('slider renders twelve segments and keeps endpoint selection', async (assert) => {
    const frame = await createDialogFrame(HTML.slider_menu);

    try {
        const doc = frame.contentDocument;
        const slider = doc.getElementById('slider');
        sliderWidget.init(slider, {
            min: 1,
            max: 5,
            value: 1,
            onValueChanged() {},
        });
        await waitForAnimationFrame();

        const ticks = slider.querySelectorAll('.adg-slide_tick');
        assert.strictEqual(ticks.length, 12, 'The slider has twelve segments');
        assert.strictEqual(slider.querySelectorAll('.adg-slide_tick--active').length, 0, 'Min activates no segments');
        assert.strictEqual(sliderWidget.getValue(), 1, 'Min retains the existing value contract');

        slider.querySelector('.adg-slide_clue--max').click();

        assert.strictEqual(sliderWidget.getValue(), 5, 'Max retains the existing value contract');
        assert.strictEqual(
            slider.querySelectorAll('.adg-slide_tick--active').length,
            12,
            'Max activates all twelve segments',
        );
    } finally {
        frame.remove();
    }
});

test('slider supports keyboard value changes and exposes its current value', async (assert) => {
    const frame = await createDialogFrame(HTML.slider_menu, false);
    let harness = null;

    try {
        const doc = frame.contentDocument;
        const win = frame.contentWindow;
        const changedValues = [];
        sliderWidget.init(doc.getElementById('slider'), {
            min: 1,
            max: 5,
            value: 3,
            minLabel: 'Min',
            maxLabel: 'Max',
            ariaLabelledBy: 'head_title',
            onValueChanged(value) {
                changedValues.push(value);
            },
        });
        await waitForAnimationFrame();

        const handle = doc.querySelector('.adg-slide_handle');
        assert.strictEqual(handle.getAttribute('aria-labelledby'), 'head_title', 'The slider uses the view heading');
        assert.strictEqual(
            doc.querySelector('.adg-slide_clue--min').textContent,
            'Min',
            'The minimum label is rendered',
        );
        assert.strictEqual(
            doc.querySelector('.adg-slide_clue--max').textContent,
            'Max',
            'The maximum label is rendered',
        );
        const pressKey = (key) => {
            handle.dispatchEvent(new win.KeyboardEvent('keydown', {
                key,
                bubbles: true,
                cancelable: true,
            }));
        };
        const assertValue = (expected, message) => {
            assert.strictEqual(sliderWidget.getValue(), expected, `${message} changes getValue()`);
            assert.strictEqual(handle.getAttribute('aria-valuenow'), String(expected), `${message} updates aria-valuenow`);
        };

        assert.strictEqual(handle.getAttribute('role'), 'slider', 'The thumb has the slider role');
        assert.strictEqual(handle.getAttribute('tabindex'), '0', 'The thumb is keyboard focusable');
        assert.strictEqual(handle.getAttribute('aria-valuemin'), '1', 'The minimum value is exposed');
        assert.strictEqual(handle.getAttribute('aria-valuemax'), '5', 'The maximum value is exposed');
        assert.strictEqual(handle.getAttribute('aria-valuenow'), '3', 'The initial value is exposed');
        assert.strictEqual(
            doc.querySelectorAll('.adg-slide_tick--active').length,
            6,
            'The midpoint activates six segments',
        );

        pressKey('ArrowRight');
        assertValue(4, 'Arrow Right');
        pressKey('ArrowLeft');
        assertValue(3, 'Arrow Left');
        pressKey('ArrowUp');
        assertValue(4, 'Arrow Up');
        pressKey('ArrowDown');
        assertValue(3, 'Arrow Down');
        pressKey('Home');
        assertValue(1, 'Home');
        pressKey('ArrowLeft');
        assertValue(1, 'Arrow Left at Home');
        assert.deepEqual(
            changedValues,
            [4, 3, 4, 3, 1],
            'Arrow Left at Home does not call onValueChanged',
        );
        pressKey('End');
        assertValue(5, 'End');
        pressKey('ArrowRight');
        assertValue(5, 'Arrow Right at End');
        assert.deepEqual(
            changedValues,
            [4, 3, 4, 3, 1, 5],
            'Arrow Right at End does not call onValueChanged',
        );

        frame.remove();
        harness = await createSliderHarness({
            singleNode: true,
            options: {
                isAdvancedSettingsOpen: true,
                isBlockOneDomain: true,
                sliderValue: 1,
            },
        });
        const adjustDocument = harness.frame.contentDocument;
        const boundaryHandle = adjustDocument.querySelector('.adg-slide_handle');
        assert.strictEqual(
            boundaryHandle.getAttribute('aria-labelledby'),
            'head_title',
            'The Adjust slider uses the localized view heading',
        );
        const readRuleState = () => ({
            blockByUrl: adjustDocument.getElementById('block-by-url-checkbox').checked,
            blockSimilar: adjustDocument.getElementById('block-similar-checkbox').checked,
            oneDomain: adjustDocument.getElementById('one-domain-checkbox').checked,
            rule: adjustDocument.getElementById('filter-rule').value,
        });
        const initialRuleState = readRuleState();
        const pressBoundaryKey = (key) => {
            boundaryHandle.dispatchEvent(new harness.frame.contentWindow.KeyboardEvent('keydown', {
                key,
                bubbles: true,
                cancelable: true,
            }));
        };

        pressBoundaryKey('ArrowLeft');
        assert.deepEqual(
            readRuleState(),
            initialRuleState,
            'Arrow Left at Home preserves checkbox and rule state',
        );
        pressBoundaryKey('ArrowRight');
        assert.deepEqual(
            readRuleState(),
            initialRuleState,
            'Arrow Right at End preserves checkbox and rule state',
        );
    } finally {
        if (harness) {
            harness.cleanup();
        }
        frame.remove();
    }
});

test('advanced keeps conditional reference and similar options with wrapping labels', async (assert) => {
    const referenceUrl = 'https://cdn.example.com/banner.png';
    const harness = await createSliderHarness({
        singleNode: true,
        includeStyles: true,
        referenceUrl,
        options: { isAdvancedSettingsOpen: true },
    });

    try {
        const doc = harness.frame.contentDocument;
        localizeDocument(doc);

        const options = [
            {
                blockId: 'one-domain-checkbox-block',
                label: 'Apply the rule to all websites',
            },
            {
                blockId: 'block-by-url-checkbox-block',
                label: 'Block by reference link',
            },
            {
                blockId: 'block-similar-checkbox-block',
                label: 'Block similar',
            },
        ];

        options.forEach(({ blockId, label }) => {
            const block = doc.getElementById(blockId);

            assert.strictEqual(
                harness.frame.contentWindow.getComputedStyle(block).display,
                'block',
                `${label} is offered`,
            );
            assert.strictEqual(block.querySelector('.form-ui-txt').textContent, label, `${label} is localized`);
        });

        const domainBlock = doc.getElementById('one-domain-checkbox-block');
        const initialHeight = domainBlock.getBoundingClientRect().height;
        const domainText = domainBlock.querySelector('.form-ui-txt');
        domainText.textContent = `${domainText.textContent} `.repeat(12);
        assert.ok(
            domainBlock.getBoundingClientRect().height > initialHeight,
            'A wrapped localized label increases its row height',
        );
    } finally {
        harness.cleanup();
    }
});

test('checkbox changes regenerate the same rule model', async (assert) => {
    const referenceUrl = 'https://cdn.example.com/banner.png';
    const harness = await createSliderHarness({
        singleNode: true,
        referenceUrl,
        options: { isAdvancedSettingsOpen: true },
    });

    try {
        const doc = harness.frame.contentDocument;
        const rule = doc.getElementById('filter-rule');
        const oneDomain = doc.getElementById('one-domain-checkbox');
        const reference = doc.getElementById('block-by-url-checkbox');
        const similar = doc.getElementById('block-similar-checkbox');
        const referenceBlock = doc.getElementById('block-by-url-checkbox-block');
        const similarBlock = doc.getElementById('block-similar-checkbox-block');

        const assertModel = ({
            message,
            isBlockOneDomain,
            isBlockByUrl,
            isBlockSimilar,
        }) => {
            const expectedRule = adguardRulesConstructor.constructRuleText(harness.element, {
                urlMask: referenceUrl,
                cssSelectorType: isBlockSimilar ? 'SIMILAR' : 'STRICT_FULL',
                isBlockOneDomain,
                url: document.location,
                ruleType: isBlockByUrl ? 'URL' : 'CSS',
            });

            assert.strictEqual(rule.value, expectedRule, `${message} keeps the constructor output`);
            assert.strictEqual(oneDomain.checked, isBlockOneDomain, `${message} keeps the domain option`);
            assert.strictEqual(reference.checked, isBlockByUrl, `${message} keeps the reference option`);
            assert.strictEqual(similar.checked, isBlockSimilar, `${message} keeps the similar option`);
            assert.strictEqual(
                referenceBlock.style.display,
                isBlockSimilar ? 'none' : 'block',
                `${message} applies reference-option visibility`,
            );
            assert.strictEqual(
                similarBlock.style.display,
                isBlockByUrl ? 'none' : 'block',
                `${message} applies similar-option visibility`,
            );
        };

        assert.strictEqual(rule.tagName, 'TEXTAREA', 'The rule model uses the new editor boundary');
        assertModel({
            message: 'Initial CSS rule',
            isBlockOneDomain: false,
            isBlockByUrl: false,
            isBlockSimilar: false,
        });

        oneDomain.click();
        assertModel({
            message: 'Domain change',
            isBlockOneDomain: true,
            isBlockByUrl: false,
            isBlockSimilar: false,
        });

        reference.click();
        assertModel({
            message: 'Reference change',
            isBlockOneDomain: true,
            isBlockByUrl: true,
            isBlockSimilar: false,
        });

        reference.click();
        assertModel({
            message: 'Reference removal',
            isBlockOneDomain: true,
            isBlockByUrl: false,
            isBlockSimilar: false,
        });

        similar.click();
        assertModel({
            message: 'Similar change',
            isBlockOneDomain: true,
            isBlockByUrl: false,
            isBlockSimilar: true,
        });

        oneDomain.click();
        assertModel({
            message: 'Domain removal with similar selectors',
            isBlockOneDomain: false,
            isBlockByUrl: false,
            isBlockSimilar: true,
        });

        similar.click();
        assertModel({
            message: 'Similar removal',
            isBlockOneDomain: false,
            isBlockByUrl: false,
            isBlockSimilar: false,
        });
    } finally {
        harness.cleanup();
    }
});

test('long rule text wraps in an editable single-rule textarea', async (assert) => {
    const harness = await createSliderHarness({
        singleNode: true,
        includeStyles: true,
        options: { isAdvancedSettingsOpen: true },
    });

    try {
        const doc = harness.frame.contentDocument;
        const win = harness.frame.contentWindow;
        localizeDocument(doc);
        const rule = doc.getElementById('filter-rule');
        const longRule = `example.com##${Array.from(
            { length: 32 },
            (unused, index) => `.long-rule-class-${index}`,
        ).join('')}`;

        assert.strictEqual(rule.tagName, 'TEXTAREA', 'The rule editor is a textarea');
        assert.strictEqual(rule.getAttribute('rows'), '2', 'The rule editor has two rows');
        assert.strictEqual(rule.getAttribute('wrap'), 'soft', 'The rule editor uses soft wrapping');
        assert.strictEqual(rule.getAttribute('aria-label'), 'Blocking rule', 'The rule editor has a localized label');
        assert.notOk(rule.readOnly, 'The rule editor is editable');
        assert.notOk(rule.disabled, 'The rule editor is enabled');

        rule.value = longRule;
        rule.dispatchEvent(new win.Event('input', { bubbles: true }));
        assert.strictEqual(rule.value, longRule, 'A long edited rule stays intact');

        rule.value = 'ab\r\ncd\u2028ef\u2029gh';
        rule.focus();
        rule.setSelectionRange(5, 7);
        rule.dispatchEvent(new win.Event('input', { bubbles: true }));

        assert.strictEqual(
            rule.value,
            'abcdefgh',
            'Browser input normalization and product handling remove LF, U+2028, and U+2029',
        );
        assert.strictEqual(rule.selectionStart, 4, 'Normalization preserves the selection start in the remaining text');
        assert.strictEqual(rule.selectionEnd, 5, 'Normalization preserves the selection end in the remaining text');
        assert.strictEqual(doc.activeElement, rule, 'Normalization preserves editor focus');
    } finally {
        harness.cleanup();
    }
});

test('copy writes the complete edited rule', async (assert) => {
    const harness = await createSliderHarness({ singleNode: true });
    const timers = stubFrameTimers(harness.frame);
    let restoreClipboard = () => {};

    try {
        const doc = harness.frame.contentDocument;
        const win = harness.frame.contentWindow;
        const rule = doc.getElementById('filter-rule');
        const copy = doc.getElementById('copy-rule');
        const writes = [];
        const longRule = `example.com##${Array.from(
            { length: 48 },
            (unused, index) => `.copied-rule-class-${index}`,
        ).join('')}`;
        restoreClipboard = replaceOwnProperty(win.navigator, 'clipboard', {
            async writeText(value) {
                writes.push(value);
            },
        });
        rule.value = longRule;
        localizeDocument(doc);

        assert.ok(copy, 'Copy is present');
        assert.strictEqual(copy && copy.tagName, 'BUTTON', 'Copy is a native button');
        assert.strictEqual(copy && copy.type, 'button', 'Copy does not submit a form');
        assert.strictEqual(copy && copy.getAttribute('i18n-title'), 'assistant_copy_rule', 'Copy uses its locale key');
        assert.strictEqual(copy && copy.getAttribute('title'), 'Copy rule', 'Copy has a localized title');
        assert.strictEqual(copy && copy.getAttribute('aria-label'), 'Copy rule', 'Copy has an accessible name');
        assert.strictEqual(copy && copy.textContent.trim(), '', 'Copy has no visible text');
        assert.strictEqual(
            copy && copy.querySelector('use').getAttribute('xlink:href'),
            '#icon-copy',
            'Copy uses the copy icon',
        );
        const icon = createTemplateDocument(HTML.svg_icons).getElementById('icon-copy');
        assert.ok(icon, 'The copy symbol exists');
        assert.strictEqual(icon && icon.getAttribute('viewBox'), '0 0 24 24', 'The copy symbol has a 24 px view box');

        if (copy) {
            copy.click();
            await Promise.resolve();
            await Promise.resolve();
        }

        assert.deepEqual(writes, [longRule], 'Copy writes the complete edited rule once');
        assert.strictEqual(copy && copy.getAttribute('data-copy-state'), 'copied', 'Copy shows a success state');
        assert.strictEqual(copy && copy.getAttribute('title'), 'Copied', 'Copy announces success in its title');
        assert.strictEqual(copy && copy.getAttribute('aria-label'), 'Copied', 'Copy announces success accessibly');
        assert.strictEqual(
            copy && copy.querySelector('use').getAttribute('xlink:href'),
            '#icon-check',
            'Copy swaps to the check icon on success',
        );
        assert.strictEqual(timers.scheduled.length, 1, 'Copy schedules one reset');
        assert.strictEqual(timers.scheduled[0].delay, 2000, 'Copy feedback stays visible for a short moment');

        timers.scheduled[0].callback();

        assert.strictEqual(copy && copy.getAttribute('data-copy-state'), null, 'The success state resets');
        assert.strictEqual(copy && copy.getAttribute('title'), 'Copy rule', 'The title resets after feedback');
        assert.strictEqual(copy && copy.getAttribute('aria-label'), 'Copy rule', 'The accessible name resets');
        assert.strictEqual(
            copy && copy.querySelector('use').getAttribute('xlink:href'),
            '#icon-copy',
            'The copy icon returns after feedback',
        );
    } finally {
        restoreClipboard();
        timers.restore();
        harness.cleanup();
    }
});

test('copy falls back when the async clipboard is unavailable', async (assert) => {
    const harness = await createSliderHarness({ singleNode: true });
    const timers = stubFrameTimers(harness.frame);
    let restoreClipboard = () => {};
    let restoreExecCommand = () => {};

    try {
        const doc = harness.frame.contentDocument;
        const win = harness.frame.contentWindow;
        const rule = doc.getElementById('filter-rule');
        const copy = doc.getElementById('copy-rule');
        const commands = [];
        const longRule = `example.com##${Array.from(
            { length: 48 },
            (unused, index) => `.fallback-rule-class-${index}`,
        ).join('')}`;
        let temporaryField = null;

        restoreClipboard = replaceOwnProperty(win.navigator, 'clipboard', undefined);
        restoreExecCommand = replaceOwnProperty(doc, 'execCommand', (command) => {
            commands.push(command);
            temporaryField = doc.activeElement;
            return true;
        });
        rule.value = longRule;
        rule.focus();
        rule.setSelectionRange(4, 12);

        assert.ok(copy, 'Copy is present');
        if (copy) {
            copy.click();
            await Promise.resolve();
            await Promise.resolve();
        }

        assert.deepEqual(commands, ['copy'], 'The document copy fallback runs once');
        assert.ok(temporaryField, 'The fallback focuses a temporary field');
        assert.notStrictEqual(temporaryField, rule, 'The fallback does not select the visible rule field');
        assert.strictEqual(temporaryField && temporaryField.tagName, 'TEXTAREA', 'The temporary field is a textarea');
        assert.strictEqual(temporaryField && temporaryField.value, longRule, 'The temporary field holds the full rule');
        assert.strictEqual(temporaryField && temporaryField.selectionStart, 0, 'The fallback selects from the start');
        assert.strictEqual(
            temporaryField && temporaryField.selectionEnd,
            longRule.length,
            'The fallback selects through the end',
        );
        assert.strictEqual(doc.activeElement, rule, 'The fallback restores rule-field focus');
        assert.strictEqual(rule.selectionStart, 4, 'The fallback restores the selection start');
        assert.strictEqual(rule.selectionEnd, 12, 'The fallback restores the selection end');
        assert.strictEqual(temporaryField && temporaryField.parentNode, null, 'The temporary field is removed');
        assert.strictEqual(doc.querySelectorAll('textarea').length, 1, 'Only the rule editor remains');
        assert.strictEqual(copy && copy.getAttribute('data-copy-state'), 'copied', 'Fallback success shows feedback');
    } finally {
        restoreExecCommand();
        restoreClipboard();
        timers.restore();
        harness.cleanup();
    }
});

test('copy fallback keeps the rule captured when Copy is clicked', async (assert) => {
    const harness = await createSliderHarness({ singleNode: true });
    const timers = stubFrameTimers(harness.frame);
    let restoreClipboard = () => {};
    let restoreExecCommand = () => {};

    try {
        const doc = harness.frame.contentDocument;
        const win = harness.frame.contentWindow;
        const rule = doc.getElementById('filter-rule');
        const copy = doc.getElementById('copy-rule');
        const originalRule = 'example.com##.captured-rule';
        let temporaryField = null;

        rule.value = originalRule;
        restoreClipboard = replaceOwnProperty(win.navigator, 'clipboard', {
            async writeText() {
                rule.value = 'example.com##.edited-after-copy';
                rule.remove();
                throw new Error('Clipboard permission denied');
            },
        });
        restoreExecCommand = replaceOwnProperty(doc, 'execCommand', (command) => {
            if (command === 'copy') {
                temporaryField = doc.activeElement;
            }
            return command === 'copy';
        });

        assert.ok(copy, 'Copy is present');
        if (copy) {
            copy.click();
            await Promise.resolve();
            await Promise.resolve();
            await Promise.resolve();
        }

        assert.strictEqual(
            temporaryField && temporaryField.value,
            originalRule,
            'The fallback copies the value captured when Copy was clicked',
        );
        assert.strictEqual(copy && copy.getAttribute('data-copy-state'), 'copied', 'Fallback success shows feedback');
    } finally {
        restoreExecCommand();
        restoreClipboard();
        timers.restore();
        harness.cleanup();
    }
});

test('copy shows a visible failure state when both clipboard paths fail', async (assert) => {
    const harness = await createSliderHarness({ singleNode: true });
    const timers = stubFrameTimers(harness.frame);
    let restoreClipboard = () => {};
    let restoreExecCommand = () => {};

    try {
        const doc = harness.frame.contentDocument;
        const win = harness.frame.contentWindow;
        const copy = doc.getElementById('copy-rule');

        restoreClipboard = replaceOwnProperty(win.navigator, 'clipboard', {
            async writeText() {
                throw new Error('Clipboard permission denied');
            },
        });
        restoreExecCommand = replaceOwnProperty(doc, 'execCommand', () => false);

        assert.ok(copy, 'Copy is present');
        if (copy) {
            copy.click();
            await Promise.resolve();
            await Promise.resolve();
            await Promise.resolve();
        }

        assert.strictEqual(copy && copy.getAttribute('data-copy-state'), 'failed', 'Copy shows a failure state');
        assert.strictEqual(
            copy && copy.getAttribute('title'),
            'Could not copy rule',
            'Copy announces failure in its title',
        );
        assert.strictEqual(
            copy && copy.getAttribute('aria-label'),
            'Could not copy rule',
            'Copy announces failure accessibly',
        );
        assert.strictEqual(
            copy && copy.querySelector('use').getAttribute('xlink:href'),
            '#icon-cross',
            'Copy swaps to the error icon on failure',
        );
    } finally {
        restoreExecCommand();
        restoreClipboard();
        timers.restore();
        harness.cleanup();
    }
});

test('preview back restores the exact adjustment state without saving', async (assert) => {
    const frame = await createDialogFrame(HTML.preview, false);
    const fixture = document.getElementById('qunit-fixture');
    const selectedElement = document.createElement('div');
    const currentElement = document.createElement('div');
    fixture.appendChild(selectedElement);
    fixture.appendChild(currentElement);
    const path = 'example.com##.saved-preview-rule';
    const options = {
        isBlockByUrl: false,
        isBlockSimilar: true,
        isBlockOneDomain: true,
        sliderValue: 3,
        isAdvancedSettingsOpen: true,
    };
    const calls = {
        adjust: [],
        restore: [],
        rule: [],
    };
    const iframeStub = {
        blockElement(...args) {
            calls.rule.push(args);
        },
        hideElementsByPath() {},
        removeIframe() {},
        showHiddenElements(...args) {
            calls.restore.push(args);
        },
        showSliderMenu(...args) {
            calls.adjust.push(args);
        },
    };
    const controller = BlockPreviewController(() => {}, iframeStub);

    try {
        selector.init(() => {});
        controller.init(frame, {
            currentElement,
            element: selectedElement,
            options,
            path,
        });
        const back = frame.contentDocument.getElementById('back-to-adjust');
        assert.ok(back, 'Back exists in Preview');
        if (back) {
            back.click();
        }

        assert.strictEqual(calls.adjust.length, 1, 'Back restores Adjust once');
        if (calls.adjust.length === 1) {
            const [receivedCurrent, receivedElement, receivedPath, receivedOptions] = calls.adjust[0];
            assert.strictEqual(receivedCurrent, currentElement, 'The current element is restored');
            assert.strictEqual(receivedElement, selectedElement, 'The existing element is restored');
            assert.strictEqual(receivedPath, path, 'The edited rule path is restored');
            assert.deepEqual(receivedOptions, options, 'The slider and Advanced options are restored');
        }
        assert.deepEqual(
            calls.restore,
            [[settings.Constants.PREVIEW_STYLE_ID]],
            'Back removes the preview style once',
        );
        assert.strictEqual(calls.rule.length, 0, 'Back does not save a rule');
    } finally {
        selector.close();
        frame.remove();
        selectedElement.remove();
        currentElement.remove();
        removeSheet('adg-styles-selector');
    }
});

test('preview close restores the element and does not save', async (assert) => {
    const frame = await createDialogFrame(HTML.preview, false);
    const selectedElement = document.createElement('div');
    document.getElementById('qunit-fixture').appendChild(selectedElement);
    const calls = {
        remove: 0,
        restore: [],
        rule: [],
    };
    const iframeStub = {
        blockElement(...args) {
            calls.rule.push(args);
        },
        hideElementsByPath() {},
        removeIframe() {
            calls.remove += 1;
        },
        showHiddenElements(...args) {
            calls.restore.push(args);
        },
        showSliderMenu() {},
    };
    const controller = BlockPreviewController(() => {}, iframeStub);

    try {
        selector.init(() => {});
        controller.init(frame, {
            element: selectedElement,
            path: 'example.com##.preview-close-rule',
            options: {},
        });
        const close = frame.contentDocument.querySelector('.main_close');
        assert.strictEqual(close.tagName, 'BUTTON', 'Close is a native button');
        close.click();

        assert.deepEqual(
            calls.restore,
            [[settings.Constants.PREVIEW_STYLE_ID]],
            'Close restores the previewed element once',
        );
        assert.strictEqual(calls.remove, 1, 'Close removes the dialog once');
        assert.strictEqual(calls.rule.length, 0, 'Close does not save a rule');
    } finally {
        selector.close();
        frame.remove();
        selectedElement.remove();
        removeSheet('adg-styles-selector');
    }
});

test('preview back exposes localized accessible names', (assert) => {
    const doc = createTemplateDocument(HTML.preview);
    localizeDocument(doc);

    const back = doc.getElementById('back-to-adjust');
    assert.ok(back, 'Back exists');
    assert.strictEqual(back && back.getAttribute('title'), 'Back', 'Back has a localized title');
    assert.strictEqual(back && back.getAttribute('aria-label'), 'Back', 'Back has a localized accessible name');
});
