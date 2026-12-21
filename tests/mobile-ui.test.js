/* global QUnit */
import IframeControllerMobile from '../src/iframe.mobile';
import SliderMenuControllerMobile from '../src/controllers/sliderMenuControllerMobile';
import selector from '../src/adguard-selector';
import protectedApi from '../src/protectedApi';
import ioc from '../src/ioc';
import settings from '../src/settings';
import localization, { localizeDocument } from '../src/localization';
import { CSS, HTML } from '../src/inline-resources';
import eyeClosedIcon from '../src/styles/img/eye-closed.svg';
import eyeOpenedIcon from '../src/styles/img/eye-opened.svg';

const { test, module } = QUnit;

/**
 * Creates a detached document with a mobile template.
 *
 * @param {string} view Mobile template.
 * @returns {Document} Template document.
 */
const createTemplateDocument = (view) => {
    const templateDocument = document.implementation.createHTMLDocument('');
    templateDocument.body.appendChild(protectedApi.createElement(view));
    return templateDocument;
};

/**
 * Creates a dialog iframe with the mobile styles.
 *
 * @param {string} view Mobile template.
 * @returns {Promise<HTMLIFrameElement>} Loaded dialog iframe.
 */
const createMobileDialogFrame = (view) => new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.className = selector.ignoreClassName();
    frame.addEventListener('load', () => {
        const styles = frame.contentDocument.createElement('style');
        styles.textContent = CSS.common + CSS.mobile;
        frame.contentDocument.head.appendChild(styles);
        frame.contentDocument.body.appendChild(protectedApi.createElement(view));
        resolve(frame);
    }, { once: true });
    document.getElementById('qunit-fixture').appendChild(frame);
});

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
 * Removes a real mobile dialog and the global picker resources.
 *
 * @param {Object} ctrl Mobile iframe controller.
 */
const cleanupMobileView = (ctrl) => {
    if (ctrl) {
        ctrl.removeIframe();
    }
    selector.close();
    const pickerStyles = document.getElementById('adg-styles-selector');
    if (pickerStyles) {
        pickerStyles.remove();
    }
};

/**
 * Shows the real mobile Start view with an optional instruction fixture.
 *
 * @param {string} [instruction] Localized instruction fixture.
 * @returns {Promise<Object>} Controller, frame, and closed root.
 */
const showMobileStart = async (instruction) => {
    let closedRoot = null;
    const originalAttachClosedShadowRoot = protectedApi.attachClosedShadowRoot;
    const originalGetMessage = localization.getMessage;
    protectedApi.attachClosedShadowRoot = (element) => {
        closedRoot = originalAttachClosedShadowRoot(element);
        return closedRoot;
    };
    if (typeof instruction === 'string') {
        localization.getMessage = (key) => (key === 'assistant_select_element_text'
            ? instruction
            : originalGetMessage(key));
    }

    const ctrl = IframeControllerMobile();
    ioc.register('iframeController', ctrl);
    const shown = new Promise((resolve) => {
        ctrl.onShowMenuItem.attach(resolve);
    });

    try {
        ctrl.showSelectorMenu();
        await shown;
    } finally {
        protectedApi.attachClosedShadowRoot = originalAttachClosedShadowRoot;
        localization.getMessage = originalGetMessage;
    }

    return {
        ctrl,
        closedRoot,
        frame: closedRoot.querySelector('iframe'),
    };
};

/**
 * Asserts visible card and frame geometry from their layout rectangles.
 *
 * @param {Object} assert QUnit assertion object.
 * @param {HTMLIFrameElement} frame Dialog iframe.
 * @returns {Object} Measured card and frame geometry.
 */
const assertVisibleCardGeometry = (assert, frame) => {
    const card = frame.contentDocument.querySelector('.main');
    const cardRect = card.getBoundingClientRect();
    const frameRect = frame.getBoundingClientRect();
    const viewportHeight = frame.contentWindow.innerHeight;
    const bodyPadding = frame.contentWindow.getComputedStyle(frame.contentDocument.body).padding;

    assert.ok(cardRect.height > 0, 'The visible card has a positive height');
    assert.strictEqual(cardRect.width, 288, 'The visible card fills the 288 px frame width');
    assert.strictEqual(frameRect.width, 288, 'The frame rectangle is 288 px wide');
    assert.strictEqual(
        frameRect.height,
        Math.ceil(cardRect.height),
        'The frame rounds up to contain the visible card height',
    );
    assert.ok(cardRect.top >= 0, 'The card top is inside the frame viewport');
    assert.ok(cardRect.bottom <= viewportHeight, 'The card bottom is not clipped by the frame');
    assert.strictEqual(bodyPadding, '0px', 'Compact views remove the legacy body padding');

    return {
        cardHeight: cardRect.height,
        frameHeight: frameRect.height,
    };
};

/**
 * Asserts that the popup shadow is outside the clipping frame content.
 *
 * @param {Object} assert QUnit assertion object.
 * @param {HTMLIFrameElement} frame Dialog iframe.
 * @param {ShadowRoot} closedRoot Closed dialog root.
 */
const assertOuterShadow = (assert, frame, closedRoot) => {
    const cardStyle = frame.contentWindow.getComputedStyle(frame.contentDocument.querySelector('.main'));
    assert.ok(frame.style.boxShadow.includes('14.4px'), 'The outer frame carries the intended blur radius');
    assert.ok(frame.style.boxShadow.includes('rgba(0, 0, 0, 0.2)'), 'The outer frame carries the shadow color');
    assert.strictEqual(cardStyle.boxShadow, 'none', 'The card has no shadow clipped by its own frame');
    assert.strictEqual(
        window.getComputedStyle(closedRoot.host).overflow,
        'visible',
        'The host does not clip the shadow',
    );
};

/**
 * Creates an animation event with a controlled name.
 *
 * @param {HTMLIFrameElement} frame Dialog iframe.
 * @param {string} animationName Animation name.
 * @returns {Event} Animation event.
 */
const createAnimationEvent = (frame, animationName) => {
    const event = new frame.contentWindow.Event('animationend', { bubbles: true });
    Object.defineProperty(event, 'animationName', { value: animationName });
    return event;
};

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

/**
 * Creates a selected-element toolbar with a nested page target.
 *
 * @returns {Promise<Object>} Toolbar fixture and recording stub.
 */
const createMobileMenuHarness = async () => {
    const frame = await createMobileDialogFrame(HTML.mobile_menu);
    const parent = document.createElement('div');
    const element = document.createElement('div');
    parent.appendChild(element);
    document.getElementById('qunit-fixture').appendChild(parent);

    const calls = {
        choose: 0,
        remove: 0,
        rule: [],
    };
    const iframeStub = {
        showSelectorMenu() {
            calls.choose += 1;
        },
        removeIframe() {
            calls.remove += 1;
        },
    };
    const controller = SliderMenuControllerMobile((rule) => {
        calls.rule.push(rule);
    }, iframeStub);

    selector.init(() => {});
    controller.init(frame, { element });

    return {
        calls,
        element,
        frame,
        iframeStub,
        parent,
        cleanup() {
            window.removeEventListener('orientationchange', iframeStub.showSelectorMenu);
            selector.close();
            frame.remove();
            parent.remove();
        },
    };
};

/**
 * Returns the target carried by the current selection frame.
 *
 * @returns {Element|null} Selected page element.
 */
const getSelectedElement = () => {
    const frameElement = Array.from(document.documentElement.children)
        .find((element) => element.target_elem);
    return frameElement ? frameElement.target_elem : null;
};

module('mobile blocking UI');

test('mobile start frame uses fixed centered positioning and localized content height', async (assert) => {
    const shortFixture = 'Short instruction';
    const longFixture = 'A longer localized instruction that wraps across several lines. '.repeat(8);
    const shortView = await showMobileStart(shortFixture);
    let longView = null;

    try {
        const { frame, closedRoot } = shortView;
        ['position', 'width', 'height', 'margin', 'top', 'right', 'bottom', 'left'].forEach((property) => {
            assert.notOk(frame.style[property].includes('40vmax'), `${property} does not use the legacy viewport size`);
        });
        assert.strictEqual(frame.style.position, 'fixed', 'The frame uses fixed positioning');
        ['top', 'right', 'bottom', 'left'].forEach((side) => {
            assert.strictEqual(frame.style[side], '0px', `${side} has a zero offset`);
        });
        assert.strictEqual(frame.style.margin, 'auto', 'The frame stays centered with automatic margins');
        assert.strictEqual(frame.style.width, '288px', 'The frame is 288 px wide');
        assert.strictEqual(closedRoot.mode, 'closed', 'The real frame remains in a closed root');

        const shortGeometry = assertVisibleCardGeometry(assert, frame);
        assertOuterShadow(assert, frame, closedRoot);

        cleanupMobileView(shortView.ctrl);
        longView = await showMobileStart(longFixture);
        const longGeometry = assertVisibleCardGeometry(assert, longView.frame);
        assertOuterShadow(assert, longView.frame, longView.closedRoot);
        assert.ok(
            longGeometry.cardHeight > shortGeometry.cardHeight,
            'The visible card and frame grow for longer localized content',
        );
        assert.strictEqual(longView.frame.style.width, '288px', 'The longer fixture retains the compact width');
    } finally {
        cleanupMobileView(shortView.ctrl);
        if (longView) {
            cleanupMobileView(longView.ctrl);
        }
    }
});

test('mobile dialog is labelled and receives focus when a view opens', async (assert) => {
    const { ctrl, frame } = await showMobileStart();

    try {
        const doc = frame.contentDocument;
        const main = doc.querySelector('.main');
        const title = doc.querySelector('.main-popup__title');

        assert.strictEqual(main.getAttribute('role'), 'dialog', 'The view is a dialog');
        assert.strictEqual(main.getAttribute('aria-modal'), 'true', 'The dialog is modal');
        assert.ok(title.id, 'The title has an id for the dialog label');
        assert.strictEqual(main.getAttribute('aria-labelledby'), title.id, 'The dialog is labelled by its title');
        assert.strictEqual(doc.activeElement, main, 'Focus moves into the dialog when the view opens');
    } finally {
        cleanupMobileView(ctrl);
    }
});

test('mobile start preserves three pixel selection options', async (assert) => {
    const { ctrl, frame } = await showMobileStart();
    const calls = [];
    const originalInit = selector.init;
    selector.init = (...args) => {
        calls.push(args);
    };

    try {
        ctrl.startSelect();

        assert.strictEqual(calls.length, 1, 'Start initializes selection once');
        assert.strictEqual(calls[0][1], undefined, 'The shared selection renderer remains in use');
        assert.deepEqual(calls[0][2], { borderWidth: 3 }, 'The mobile frame stays 3 px wide');
        assert.ok(
            frame.contentDocument.querySelector('.adg-selection-hint'),
            'The shared start path continues to the selection hint',
        );
    } finally {
        cleanupMobileView(ctrl);
        selector.init = originalInit;
    }
});

test('selection hint preserves nonced styles in its real frame', async (assert) => {
    const originalGetStyleNonce = settings.getStyleNonce;
    const expectedNonce = 'mobile-hint-test-nonce';
    settings.getStyleNonce = () => expectedNonce;
    let view = null;

    try {
        view = await showMobileStart();
        const { ctrl, frame, closedRoot } = view;
        ctrl.startSelect();

        const doc = frame.contentDocument;
        const hint = doc.querySelector('.adg-selection-hint');
        const dialogStyles = doc.querySelectorAll('style');
        assert.strictEqual(hint.getAttribute('role'), 'status', 'The hint is announced as a status region');
        assert.strictEqual(hint.getAttribute('aria-live'), 'polite', 'The hint uses polite announcements');
        const localizedText = Array.from(hint.childNodes)
            .filter((node) => node.nodeType === 3)
            .map((node) => node.textContent)
            .join('');
        const hintStyle = frame.contentWindow.getComputedStyle(hint);
        const expectedCardBackground = frame.contentWindow.matchMedia('(prefers-color-scheme: dark)').matches
            ? 'rgb(61, 61, 61)'
            : 'rgb(255, 255, 255)';

        assert.strictEqual(localizedText, 'Tap an element to block', 'The real hint keeps its localized text');
        assert.strictEqual(dialogStyles.length, 1, 'The real hint retains one dialog stylesheet');
        if (dialogStyles.length === 1) {
            assert.strictEqual(
                dialogStyles[0].getAttribute('nonce'),
                expectedNonce,
                'The surviving dialog stylesheet retains its nonce',
            );
        }
        assert.strictEqual(hintStyle.paddingTop, '8px', 'The real hint has computed 8 px padding');
        assert.strictEqual(hintStyle.paddingLeft, '8px', 'The real hint has computed horizontal padding');
        assert.strictEqual(hintStyle.fontSize, '14px', 'The real hint has computed 14 px text');
        assert.strictEqual(hintStyle.backgroundColor, expectedCardBackground, 'The real hint keeps its card token');
        assert.strictEqual(hintStyle.animationName, 'adg-selection-hint-fade', 'The real fade animation survives');
        assert.strictEqual(hintStyle.animationDuration, '2s', 'The real fade keeps its 2 second duration');
        assertVisibleCardGeometry(assert, frame);
        assertOuterShadow(assert, frame, closedRoot);
    } finally {
        if (view) {
            cleanupMobileView(view.ctrl);
        }
        settings.getStyleNonce = originalGetStyleNonce;
    }
});

test('selection hint hides only after fade animationend', async (assert) => {
    const { ctrl, frame } = await showMobileStart();
    const timers = stubFrameTimers(frame);
    let hideCalls = 0;
    let cancelCalls = 0;
    const restoreHide = replaceOwnProperty(ctrl, 'hideIframe', () => {
        hideCalls += 1;
    });
    let restoreAnimations = () => {};

    try {
        ctrl.startSelect();
        const hint = frame.contentDocument.querySelector('.adg-selection-hint');
        assert.ok(hint, 'Start shows the hint');
        if (!hint) {
            return;
        }
        restoreAnimations = replaceOwnProperty(hint, 'getAnimations', () => [{
            cancel() {
                cancelCalls += 1;
            },
        }]);

        assert.strictEqual(hideCalls, 0, 'Initialization does not hide the hint');
        hint.dispatchEvent(createAnimationEvent(frame, 'another-animation'));
        assert.strictEqual(hideCalls, 0, 'An unrelated animation event does not hide the hint');
        assert.strictEqual(timers.scheduled.length, 1, 'One fallback is scheduled');

        hint.dispatchEvent(createAnimationEvent(frame, 'adg-selection-hint-fade'));

        assert.strictEqual(hideCalls, 1, 'The matching animation event hides once');
        assert.deepEqual(timers.cleared, [timers.scheduled[0].id], 'The matching event cancels the fallback');
        assert.strictEqual(cancelCalls, 1, 'The matching event cancels the animation');
        hint.dispatchEvent(createAnimationEvent(frame, 'adg-selection-hint-fade'));
        assert.strictEqual(hideCalls, 1, 'A repeated event cannot hide again');
    } finally {
        cleanupMobileView(ctrl);
        restoreAnimations();
        restoreHide();
        timers.restore();
    }
});

test('selection hint fallback hides after fade grace period', async (assert) => {
    const { ctrl, frame } = await showMobileStart();
    const timers = stubFrameTimers(frame);
    let hideCalls = 0;
    const restoreHide = replaceOwnProperty(ctrl, 'hideIframe', () => {
        hideCalls += 1;
    });

    try {
        ctrl.startSelect();
        const hint = frame.contentDocument.querySelector('.adg-selection-hint');
        assert.strictEqual(timers.scheduled.length, 1, 'One frame fallback is captured');
        if (!hint || timers.scheduled.length !== 1) {
            return;
        }
        const fallback = timers.scheduled[0];
        assert.strictEqual(fallback.delay, 2250, 'The fallback allows the fade and a bounded grace period');

        fallback.callback();
        assert.strictEqual(hideCalls, 1, 'The fallback hides once without an animation event');
        hint.dispatchEvent(createAnimationEvent(frame, 'adg-selection-hint-fade'));
        fallback.callback();
        assert.strictEqual(hideCalls, 1, 'The animation and repeated fallback cannot hide again');
    } finally {
        cleanupMobileView(ctrl);
        restoreHide();
        timers.restore();
    }
});

test('leaving the hint cancels listener fallback and animation', async (assert) => {
    const { ctrl, frame } = await showMobileStart();
    const timers = stubFrameTimers(frame);
    let hideCalls = 0;
    let cancelCalls = 0;
    const removedListeners = [];
    const restoreHide = replaceOwnProperty(ctrl, 'hideIframe', () => {
        hideCalls += 1;
    });
    let restoreAnimations = () => {};
    let restoreRemoveListener = () => {};

    try {
        ctrl.startSelect();
        const hint = frame.contentDocument.querySelector('.adg-selection-hint');
        assert.ok(hint, 'Start shows the hint');
        if (!hint) {
            return;
        }
        const originalRemoveEventListener = hint.removeEventListener;
        restoreRemoveListener = replaceOwnProperty(hint, 'removeEventListener', (type, listener) => {
            removedListeners.push({ listener, type });
            originalRemoveEventListener.call(hint, type, listener);
        });
        restoreAnimations = replaceOwnProperty(hint, 'getAnimations', () => [{
            cancel() {
                cancelCalls += 1;
            },
        }]);
        const fallback = timers.scheduled[0];
        const animationEvent = createAnimationEvent(frame, 'adg-selection-hint-fade');

        ctrl.removeIframe();

        assert.strictEqual(removedListeners.length, 1, 'Close removes the animation listener');
        assert.strictEqual(removedListeners[0].type, 'animationend', 'The removed listener is for animationend');
        assert.deepEqual(timers.cleared, [fallback.id], 'Close clears the fallback');
        assert.strictEqual(cancelCalls, 1, 'Close cancels the active animation');

        hint.dispatchEvent(animationEvent);
        fallback.callback();
        assert.strictEqual(hideCalls, 0, 'Saved events and callbacks cannot hide a later state');
    } finally {
        cleanupMobileView(ctrl);
        restoreAnimations();
        restoreRemoveListener();
        restoreHide();
        timers.restore();
    }
});

test('mobile toolbar keeps five accessible controls', async (assert) => {
    const controls = [
        {
            selector: '.adg-close',
            key: 'assistant_close',
            name: 'Close',
        },
        {
            selector: '.adg-minus',
            key: 'assistant_reduce',
            name: 'Reduce',
        },
        {
            selector: '.adg-plus',
            key: 'assistant_expand',
            name: 'Expand',
        },
        {
            selector: '.adg-preview',
            key: 'assistant_preview',
            name: 'Preview',
        },
        {
            selector: '.adg-accept',
            key: 'assistant_confirm',
            name: 'Confirm',
        },
    ];
    const templateDocument = createTemplateDocument(HTML.mobile_menu);
    localizeDocument(templateDocument);
    const buttons = templateDocument.querySelectorAll('.main-menu__btn');

    assert.strictEqual(buttons.length, 5, 'The toolbar has five native controls');
    controls.forEach((control, index) => {
        const button = buttons[index];
        assert.ok(button && button.matches(`button${control.selector}`), `${control.name} is a native button`);
        if (!button) {
            return;
        }
        assert.strictEqual(button.getAttribute('i18n-title'), control.key, `${control.name} uses its locale key`);
        assert.strictEqual(button.getAttribute('title'), control.name, `${control.name} has a localized title`);
        assert.strictEqual(button.getAttribute('aria-label'), control.name, `${control.name} has an accessible name`);
        assert.strictEqual(button.textContent, '', `${control.name} has no raw English text`);
    });

    const frame = await createMobileDialogFrame(HTML.mobile_menu);
    try {
        const doc = frame.contentDocument;
        localizeDocument(doc);
        controls.forEach((control) => {
            assert.ok(doc.querySelector(control.selector), `${control.name} exists in the real frame`);
        });
    } finally {
        frame.remove();
    }
});

test('confirm retains icon button semantics', async (assert) => {
    const frame = await createMobileDialogFrame(HTML.mobile_menu);

    try {
        const doc = frame.contentDocument;
        localizeDocument(doc);
        const confirm = doc.querySelector('.adg-accept');

        assert.strictEqual(confirm.tagName, 'BUTTON', 'Confirm is a native button');
        assert.strictEqual(confirm.textContent, '', 'Confirm remains an icon-only button');
        assert.strictEqual(confirm.getAttribute('aria-label'), 'Confirm', 'Confirm has its localized accessible name');
    } finally {
        frame.remove();
    }
});

test('mobile reduce and expand preserve selection traversal', async (assert) => {
    const harness = await createMobileMenuHarness();

    try {
        const { frame, element, parent } = harness;
        const doc = frame.contentDocument;
        localizeDocument(doc);
        const reduce = doc.querySelector('.adg-minus');
        const expand = doc.querySelector('.adg-plus');

        assert.strictEqual(reduce.getAttribute('aria-label'), 'Reduce', 'Reduce has its localized name');
        assert.strictEqual(expand.getAttribute('aria-label'), 'Expand', 'Expand has its localized name');
        assert.strictEqual(getSelectedElement(), element, 'The original element is selected');

        expand.click();
        assert.strictEqual(getSelectedElement(), parent, 'Expand selects the parent element');

        reduce.click();
        assert.strictEqual(getSelectedElement(), element, 'Reduce returns to the original element');
        assert.strictEqual(harness.calls.rule.length, 0, 'Traversal does not save a rule');
    } finally {
        harness.cleanup();
    }
});

test('mobile preview toggles closed eye and control state', async (assert) => {
    const harness = await createMobileMenuHarness();

    try {
        const { element, frame } = harness;
        const doc = frame.contentDocument;
        const win = frame.contentWindow;
        const preview = doc.querySelector('.adg-preview');
        const disabledDuringPreview = ['.adg-close', '.adg-minus', '.adg-plus'];

        assert.strictEqual(preview.getAttribute('aria-pressed'), 'false', 'Preview starts unpressed');
        assert.ok(
            win.getComputedStyle(preview).backgroundImage.includes(eyeOpenedIcon),
            'Preview starts with the open-eye icon',
        );

        preview.click();

        assert.ok(preview.classList.contains('active'), 'Preview has its active class');
        assert.strictEqual(preview.getAttribute('aria-pressed'), 'true', 'Preview exposes its pressed state');
        assert.ok(
            win.getComputedStyle(preview).backgroundImage.includes(eyeClosedIcon),
            'Active Preview uses the closed-eye icon',
        );
        assert.ok(element.classList.contains('sg_hide_element'), 'Preview hides the selected element');
        disabledDuringPreview.forEach((selectorText) => {
            assert.ok(doc.querySelector(selectorText).disabled, `${selectorText} is disabled during Preview`);
        });
        assert.notOk(doc.querySelector('.adg-accept').disabled, 'Confirm remains available during Preview');

        preview.click();

        assert.notOk(preview.classList.contains('active'), 'Exiting Preview removes its active class');
        assert.strictEqual(preview.getAttribute('aria-pressed'), 'false', 'Exiting Preview restores aria-pressed');
        assert.ok(
            win.getComputedStyle(preview).backgroundImage.includes(eyeOpenedIcon),
            'Exiting Preview restores the open-eye icon',
        );
        assert.notOk(element.classList.contains('sg_hide_element'), 'Exiting Preview restores the element');
        disabledDuringPreview.forEach((selectorText) => {
            assert.notOk(doc.querySelector(selectorText).disabled, `${selectorText} is restored after Preview`);
        });
        assert.strictEqual(getSelectedElement(), element, 'Exiting Preview restores the current selection');
    } finally {
        harness.cleanup();
    }
});

test('mobile close returns to Start without saving', async (assert) => {
    const harness = await createMobileMenuHarness();

    try {
        harness.frame.contentDocument.querySelector('.adg-close').click();

        assert.strictEqual(harness.calls.choose, 1, 'Close returns to Start once');
        assert.strictEqual(harness.calls.remove, 0, 'Close does not remove the dialog');
        assert.strictEqual(harness.calls.rule.length, 0, 'Close does not save a rule');
    } finally {
        harness.cleanup();
    }
});

test('leaving the slider menu removes its orientation change handler', async (assert) => {
    const { ctrl, frame } = await showMobileStart();
    const restoreAddRule = replaceOwnProperty(ioc.dependencies, 'addRule', () => {});
    const parent = document.createElement('div');
    const element = document.createElement('div');
    parent.appendChild(element);
    document.getElementById('qunit-fixture').appendChild(parent);

    try {
        selector.init(() => {});
        const sliderShown = new Promise((resolve) => {
            ctrl.onShowMenuItem.attach(resolve);
        });
        ctrl.showSliderMenu(element);
        await sliderShown;

        assert.ok(frame.contentDocument.querySelector('.main-menu'), 'The slider menu is shown');

        const startShown = new Promise((resolve) => {
            ctrl.onShowMenuItem.attach(resolve);
        });
        frame.contentDocument.querySelector('.adg-close').click();
        await startShown;

        assert.ok(frame.contentDocument.querySelector('.main-popup'), 'Close returns to Start');
        assert.strictEqual(frame.style.display, 'block', 'Start is visible');

        window.dispatchEvent(new Event('orientationchange'));

        assert.strictEqual(frame.style.display, 'block', 'Orientation change keeps Start visible');
        assert.ok(frame.contentDocument.querySelector('.main-popup'), 'Start stays mounted after orientation change');
    } finally {
        cleanupMobileView(ctrl);
        restoreAddRule();
        parent.remove();
    }
});

test('selected element replaces the hint with the persistent toolbar', async (assert) => {
    const { ctrl, frame, closedRoot } = await showMobileStart();
    const timers = stubFrameTimers(frame);
    const parent = document.createElement('div');
    const element = document.createElement('div');
    parent.appendChild(element);
    document.getElementById('qunit-fixture').appendChild(parent);

    let onElementSelected = null;
    const originalSelectorInit = selector.init;
    const restoreSelectorInit = replaceOwnProperty(selector, 'init', (callback, ...args) => {
        onElementSelected = callback;
        return originalSelectorInit(callback, ...args);
    });
    const restoreAddRule = replaceOwnProperty(ioc.dependencies, 'addRule', () => {});
    const originalHideIframe = ctrl.hideIframe;
    let hideCalls = 0;
    const restoreHideIframe = replaceOwnProperty(ctrl, 'hideIframe', () => {
        hideCalls += 1;
        originalHideIframe();
    });
    let restoreAnimations = () => {};
    let restoreRemoveListener = () => {};

    try {
        ctrl.startSelect();
        const hint = frame.contentDocument.querySelector('.adg-selection-hint');
        const fallback = timers.scheduled[0];
        assert.strictEqual(typeof onElementSelected, 'function', 'Selection retains its model callback');
        assert.ok(hint, 'The transient hint is shown before selection');
        assert.ok(fallback, 'The hint fallback is scheduled');
        if (!hint || !fallback || typeof onElementSelected !== 'function') {
            return;
        }

        let cancelCalls = 0;
        const removedListeners = [];
        const originalRemoveEventListener = hint.removeEventListener;
        restoreRemoveListener = replaceOwnProperty(hint, 'removeEventListener', (type, listener) => {
            removedListeners.push({ listener, type });
            originalRemoveEventListener.call(hint, type, listener);
        });
        restoreAnimations = replaceOwnProperty(hint, 'getAnimations', () => [{
            cancel() {
                cancelCalls += 1;
            },
        }]);

        onElementSelected(element);

        const doc = frame.contentDocument;
        const toolbar = doc.querySelector('.main-menu');
        const controls = Array.from(doc.querySelectorAll('.main-menu__btn'));
        assert.strictEqual(doc.querySelector('.adg-selection-hint'), null, 'The selected state removes the hint');
        assert.strictEqual(controls.length, 5, 'All five toolbar controls are present');
        assert.strictEqual(removedListeners.length, 1, 'Selection removes the hint animation listener');
        assert.deepEqual(timers.cleared, [fallback.id], 'Selection cancels the hint fallback');
        assert.strictEqual(cancelCalls, 1, 'Selection cancels the hint animation');
        assert.strictEqual(frame.style.width, '288px', 'The selected frame is 288 px wide');
        assert.strictEqual(frame.style.position, 'fixed', 'The selected frame uses fixed positioning');
        assert.strictEqual(frame.style.bottom, '0px', 'The selected frame stays at the bottom');
        assert.strictEqual(frame.style.left, '50%', 'The selected frame stays horizontally centered');
        assert.strictEqual(
            frame.style.transform,
            'translateX(-50%)',
            'The selected frame keeps its centering transform',
        );
        assertVisibleCardGeometry(assert, frame);
        assertOuterShadow(assert, frame, closedRoot);
        assert.strictEqual(toolbar.getBoundingClientRect().height, 40, 'The English toolbar is 40 px high');

        doc.querySelector('.adg-plus').click();
        doc.querySelector('.adg-minus').click();
        const controlsAfterTraversal = Array.from(doc.querySelectorAll('.main-menu__btn'));
        assert.ok(
            controls.every((control, index) => control === controlsAfterTraversal[index]),
            'Selection changes retain the same five toolbar controls',
        );
        assert.strictEqual(doc.querySelector('.adg-selection-hint'), null, 'Selection changes do not restore the hint');
        assert.strictEqual(timers.scheduled.length, 1, 'Selection changes do not schedule another hint timer');

        const hideCallsBeforeHintCallbacks = hideCalls;
        hint.dispatchEvent(createAnimationEvent(frame, 'adg-selection-hint-fade'));
        fallback.callback();
        assert.strictEqual(
            hideCalls,
            hideCallsBeforeHintCallbacks,
            'Saved hint callbacks cannot hide the persistent toolbar',
        );
        assert.strictEqual(frame.style.display, 'block', 'The persistent toolbar stays visible');
    } finally {
        cleanupMobileView(ctrl);
        restoreAnimations();
        restoreRemoveListener();
        restoreHideIframe();
        restoreAddRule();
        restoreSelectorInit();
        timers.restore();
        parent.remove();
    }
});
