/* global QUnit */
import IframeControllerMobile from '../src/iframe.mobile';
import SliderMenuControllerMobile from '../src/controllers/sliderMenuControllerMobile';
import selector from '../src/adguard-selector';
import protectedApi from '../src/protectedApi';
import ioc from '../src/ioc';
import settings from '../src/settings';
import localization, { localizeDocument } from '../src/localization';
import { CSS, HTML } from '../src/inline-resources';
import checkIcon from '../src/styles/img/check.svg';
import crossIcon from '../src/styles/img/cross.svg';
import eyeClosedIcon from '../src/styles/img/eye-closed.svg';
import eyeOpenedIcon from '../src/styles/img/eye-opened.svg';
import minusIcon from '../src/styles/img/minus.svg';
import plusIcon from '../src/styles/img/plus.svg';

const { test, module } = QUnit;

const PRIMARY = 'rgb(103, 178, 121)';
const PRIMARY_HOVER = 'rgb(81, 159, 99)';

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
 * Finds the last style rule with an exact selector.
 *
 * @param {Document} doc Dialog document.
 * @param {string} selectorText Exact selector text.
 * @returns {CSSStyleRule|null} Matching rule.
 */
const findStyleRule = (doc, selectorText) => {
    const matches = [];
    const visit = (rules) => {
        Array.from(rules).forEach((rule) => {
            if (rule.type === CSSRule.MEDIA_RULE) {
                visit(rule.cssRules);
            } else if (rule.type === CSSRule.STYLE_RULE && rule.selectorText === selectorText) {
                matches.push(rule);
            }
        });
    };

    Array.from(doc.styleSheets).forEach((sheet) => visit(sheet.cssRules));
    const [lastMatch] = matches.slice(-1);
    return lastMatch || null;
};

/**
 * Applies nested color-scheme media rules unconditionally in a test frame.
 *
 * @param {HTMLIFrameElement} frame Dialog iframe.
 * @param {string} colorScheme Color scheme to apply.
 */
const applyColorSchemeRules = (frame, colorScheme) => {
    const colorRules = [];
    Array.from(frame.contentDocument.styleSheets).forEach((sheet) => {
        Array.from(sheet.cssRules).forEach((rule) => {
            if (rule.type === CSSRule.MEDIA_RULE
                && rule.conditionText.includes(`prefers-color-scheme: ${colorScheme}`)) {
                Array.from(rule.cssRules).forEach((nestedRule) => {
                    colorRules.push(nestedRule.cssText);
                });
            }
        });
    });

    const style = frame.contentDocument.createElement('style');
    style.textContent = colorRules.join('\n');
    frame.contentDocument.body.appendChild(style);
};

/**
 * Finds a keyframes rule by its animation name.
 *
 * @param {Document} doc Dialog document.
 * @param {string} name Animation name.
 * @returns {CSSKeyframesRule|null} Matching keyframes rule.
 */
const findKeyframesRule = (doc, name) => {
    const matches = [];
    const visit = (rules) => {
        Array.from(rules).forEach((rule) => {
            if (rule.type === CSSRule.MEDIA_RULE) {
                visit(rule.cssRules);
            } else if (rule.type === CSSRule.KEYFRAMES_RULE && rule.name === name) {
                matches.push(rule);
            }
        });
    };

    Array.from(doc.styleSheets).forEach((sheet) => visit(sheet.cssRules));
    return matches[0] || null;
};

/**
 * Serializes a CSS color through the browser.
 *
 * @param {HTMLIFrameElement} frame Dialog iframe.
 * @param {string} value CSS color value.
 * @returns {string} Computed color.
 */
const serializeColor = (frame, value) => {
    const probe = frame.contentDocument.createElement('div');
    probe.style.color = value;
    frame.contentDocument.body.appendChild(probe);
    const { color } = frame.contentWindow.getComputedStyle(probe);
    probe.remove();
    return color;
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

test('mobile start shows compact copy and a single text start action', (assert) => {
    const doc = createTemplateDocument(HTML.popup);
    localizeDocument(doc);

    const title = doc.querySelector('[i18n="assistant_select_element"]');
    const instruction = doc.querySelector('[i18n="assistant_select_element_text"]');
    const start = doc.querySelector('.start-select-mode');
    const close = doc.querySelector('button.adg-close');

    assert.strictEqual(title.textContent, 'Block an element', 'The existing title is localized');
    assert.strictEqual(
        instruction.textContent,
        'Choose an element on the page to block. Refresh the page to cancel the element blocking mode.',
        'The existing instruction is localized',
    );
    assert.strictEqual(doc.querySelectorAll('.start-select-mode').length, 1, 'Start appears once');
    assert.strictEqual(start.textContent, 'Start', 'Start uses localized text');
    assert.strictEqual(
        start.className,
        'btn btn-active start-select-mode main-popup__btn',
        'Start uses primary classes',
    );
    assert.strictEqual(start.children.length, 0, 'Start has no leading icon or other child markup');
    assert.ok(close, 'Close is a native button');
    if (close) {
        assert.strictEqual(close.getAttribute('i18n-title'), 'assistant_close', 'Close uses the shared locale key');
        assert.strictEqual(close.getAttribute('title'), 'Close', 'Close has a localized title');
        assert.strictEqual(close.getAttribute('aria-label'), 'Close', 'Close has a localized accessible name');
    }
    assert.strictEqual(doc.querySelector('.main-popup__logo'), null, 'The logo is removed');
    assert.strictEqual(doc.querySelector('#appVersion, .main-version'), null, 'The version is removed');
    assert.strictEqual(doc.querySelector('.cancel-select-mode'), null, 'The duplicate Cancel is removed');
    assert.strictEqual(doc.querySelectorAll('.main-popup__btn').length, 1, 'Start is the only main button');
});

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

test('mobile start uses primary green default and hover colors', async (assert) => {
    const frame = await createMobileDialogFrame(HTML.popup);

    try {
        const doc = frame.contentDocument;
        const start = doc.querySelector('.start-select-mode');
        const hoverRule = findStyleRule(doc, '.main-popup .start-select-mode.btn-active:hover');

        assert.ok(start.classList.contains('btn-active'), 'Start uses the primary action class');
        assert.strictEqual(
            frame.contentWindow.getComputedStyle(start).backgroundColor,
            PRIMARY,
            'Start uses the green default',
        );
        assert.ok(hoverRule, 'Start has a scoped hover rule');
        if (hoverRule) {
            assert.strictEqual(
                serializeColor(frame, hoverRule.style.backgroundColor),
                PRIMARY_HOVER,
                'Start uses the green hover token',
            );
        }
        assert.strictEqual(findStyleRule(doc, '.main-popup__btn--green'), null, 'The legacy green rule is removed');
        assert.strictEqual(findStyleRule(doc, '.main-popup__btn--green:hover'), null, 'The legacy hover is removed');
    } finally {
        frame.remove();
    }
});

test('mobile start uses compact spacing typography and control geometry', async (assert) => {
    const { ctrl, frame } = await showMobileStart();

    try {
        const doc = frame.contentDocument;
        const win = frame.contentWindow;
        const main = doc.querySelector('.main-popup');
        const mainStyle = win.getComputedStyle(main);
        const titleStyle = win.getComputedStyle(doc.querySelector('.main-popup__title'));
        const instructionStyle = win.getComputedStyle(doc.querySelector('.main-popup__content'));
        const start = doc.querySelector('.start-select-mode');
        const startStyle = win.getComputedStyle(start);
        const closeStyle = win.getComputedStyle(doc.querySelector('.adg-close'));

        assert.strictEqual(mainStyle.paddingTop, '16px', 'Start has 16 px top padding');
        assert.strictEqual(mainStyle.paddingRight, '8px', 'Start has 8 px right padding');
        assert.strictEqual(mainStyle.paddingBottom, '8px', 'Start has 8 px bottom padding');
        assert.strictEqual(mainStyle.paddingLeft, '8px', 'Start has 8 px left padding');
        assert.strictEqual(mainStyle.rowGap, '16px', 'Start has a 16 px content gap');
        assert.strictEqual(titleStyle.fontSize, '18px', 'The title is 18 px');
        assert.strictEqual(titleStyle.fontWeight, '700', 'The title is bold');
        assert.strictEqual(titleStyle.lineHeight, '21.6px', 'The title line height is 1.2');
        assert.strictEqual(instructionStyle.fontSize, '12px', 'The instruction is 12 px');
        assert.strictEqual(instructionStyle.fontWeight, '400', 'The instruction has regular weight');
        assert.strictEqual(instructionStyle.lineHeight, '15.6px', 'The instruction line height is 1.3');
        assert.strictEqual(startStyle.height, '40px', 'Start is 40 px high');
        assert.strictEqual(startStyle.fontWeight, '400', 'Start has regular weight');
        assert.strictEqual(
            start.getBoundingClientRect().width,
            main.getBoundingClientRect().width - 16,
            'Start fills the card width minus its horizontal padding',
        );
        assert.strictEqual(start.getBoundingClientRect().width, 272, 'The full-width Start is 272 px in the card');
        assert.strictEqual(closeStyle.width, '24px', 'Close is 24 px wide');
        assert.strictEqual(closeStyle.height, '24px', 'Close is 24 px high');
        assert.strictEqual(closeStyle.top, '7px', 'Close is 7 px from the top');
        assert.strictEqual(closeStyle.right, '7px', 'Close is 7 px from the right');
    } finally {
        cleanupMobileView(ctrl);
    }
});

test('selection hint uses localized text and fade metrics', async (assert) => {
    assert.ok(HTML.mobile_hint, 'The hint template is registered');
    if (!HTML.mobile_hint) {
        return;
    }

    const doc = createTemplateDocument(HTML.mobile_hint);
    localizeDocument(doc);
    const hint = doc.querySelector('.adg-selection-hint');
    assert.strictEqual(hint.textContent, 'Tap an element to block', 'The hint is localized');
    assert.ok(hint.classList.contains('adg-selection-hint-fade'), 'The hint has its fade class');
    assert.strictEqual(hint.querySelector('button, a, input, select, textarea'), null, 'The hint has no controls');

    const frame = await createMobileDialogFrame(HTML.mobile_hint);
    try {
        const style = frame.contentWindow.getComputedStyle(frame.contentDocument.querySelector('.adg-selection-hint'));
        const keyframes = findKeyframesRule(frame.contentDocument, 'adg-selection-hint-fade');
        assert.strictEqual(style.paddingTop, '8px', 'The hint has 8 px vertical padding');
        assert.strictEqual(style.paddingLeft, '8px', 'The hint has 8 px horizontal padding');
        assert.strictEqual(style.fontSize, '14px', 'The hint text is 14 px');
        assert.strictEqual(style.lineHeight, '18.2px', 'The hint line height is 1.3');
        assert.strictEqual(style.animationName, 'adg-selection-hint-fade', 'The fade animation is assigned');
        assert.strictEqual(style.animationDuration, '2s', 'The complete fade lasts 2 seconds');
        assert.ok(keyframes, 'The fade keyframes exist');
        if (keyframes) {
            const frames = Array.from(keyframes.cssRules);
            const from = frames.find((rule) => rule.keyText === '0%');
            const to = frames.find((rule) => rule.keyText === '100%');
            const visibleMiddle = frames.some((rule) => rule.keyText !== '0%'
                && rule.keyText !== '100%'
                && rule.style.opacity === '1');
            assert.strictEqual(from && from.style.opacity, '0', 'The fade starts transparent');
            assert.ok(visibleMiddle, 'The fade is visible during its middle keyframes');
            assert.strictEqual(to && to.style.opacity, '0', 'The fade ends transparent');
        }
    } finally {
        frame.remove();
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

test('mobile toolbar keeps five compact accessible controls', async (assert) => {
    const controls = [
        {
            selector: '.adg-close',
            key: 'assistant_close',
            name: 'Close',
            icon: crossIcon,
        },
        {
            selector: '.adg-minus',
            key: 'assistant_reduce',
            name: 'Reduce',
            icon: minusIcon,
        },
        {
            selector: '.adg-plus',
            key: 'assistant_expand',
            name: 'Expand',
            icon: plusIcon,
        },
        {
            selector: '.adg-preview',
            key: 'assistant_preview',
            name: 'Preview',
            icon: eyeOpenedIcon,
        },
        {
            selector: '.adg-accept',
            key: 'assistant_confirm',
            name: 'Confirm',
            icon: checkIcon,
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
        const toolbarStyle = frame.contentWindow.getComputedStyle(doc.querySelector('.main-menu'));
        assert.strictEqual(toolbarStyle.paddingRight, '8px', 'The toolbar has 8 px right padding');
        assert.strictEqual(toolbarStyle.paddingLeft, '8px', 'The toolbar has 8 px left padding');

        controls.forEach((control) => {
            const button = doc.querySelector(control.selector);
            assert.ok(button, `${control.name} exists in the real frame`);
            if (!button) {
                return;
            }
            const style = frame.contentWindow.getComputedStyle(button);
            assert.strictEqual(style.backgroundSize, '24px 24px', `${control.name} uses a 24 px icon`);
            assert.ok(style.backgroundImage.includes(control.icon), `${control.name} retains its assigned icon`);
            assert.ok(
                button.getBoundingClientRect().width >= 40,
                `${control.name} is at least 40 px wide`,
            );
            assert.ok(parseFloat(style.minWidth) >= 40, `${control.name} has a 40 px minimum width`);
            assert.strictEqual(style.paddingTop, '8px', `${control.name} has 8 px top padding`);
            assert.strictEqual(style.paddingBottom, '8px', `${control.name} has 8 px bottom padding`);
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
        const style = frame.contentWindow.getComputedStyle(confirm);

        assert.strictEqual(
            confirm.className,
            'adg-accept main-menu__btn main-menu__btn--accept',
            'Confirm retains its exact icon-button classes',
        );
        assert.strictEqual(confirm.textContent, '', 'Confirm remains an icon-only button');
        assert.strictEqual(confirm.getAttribute('aria-label'), 'Confirm', 'Confirm has its localized accessible name');
        assert.ok(style.backgroundImage.includes(checkIcon), 'Confirm retains the check icon');
        ['btn-active', 'btn-default', 'btn-cancel'].forEach((className) => {
            assert.notOk(confirm.classList.contains(className), `Confirm does not use ${className}`);
        });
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

test('mobile close exits without saving', async (assert) => {
    const harness = await createMobileMenuHarness();

    try {
        harness.frame.contentDocument.querySelector('.adg-close').click();

        assert.strictEqual(harness.calls.remove, 1, 'Close removes the dialog once');
        assert.strictEqual(harness.calls.choose, 0, 'Close does not return to Start');
        assert.strictEqual(harness.calls.rule.length, 0, 'Close does not save a rule');
    } finally {
        harness.cleanup();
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

test('mobile themes keep green accent and card tokens', async (assert) => {
    const frame = await createMobileDialogFrame(HTML.popup);

    try {
        const doc = frame.contentDocument;
        const win = frame.contentWindow;
        doc.body.appendChild(protectedApi.createElement(HTML.mobile_menu));
        const cards = [doc.querySelector('.main-popup'), doc.querySelector('.main-menu')];
        const start = doc.querySelector('.start-select-mode');

        applyColorSchemeRules(frame, 'light');
        cards.forEach((card, index) => {
            const style = win.getComputedStyle(card);
            assert.strictEqual(style.backgroundColor, 'rgb(255, 255, 255)', `Light card ${index + 1} keeps its token`);
            assert.strictEqual(style.borderRadius, '8px', `Light card ${index + 1} keeps the compact radius`);
        });
        assert.strictEqual(win.getComputedStyle(start).backgroundColor, PRIMARY, 'The light accent stays green');

        applyColorSchemeRules(frame, 'dark');
        cards.forEach((card, index) => {
            const style = win.getComputedStyle(card);
            assert.strictEqual(style.backgroundColor, 'rgb(61, 61, 61)', `Dark card ${index + 1} keeps its token`);
            assert.strictEqual(style.borderRadius, '8px', `Dark card ${index + 1} keeps the compact radius`);
        });
        assert.strictEqual(win.getComputedStyle(start).backgroundColor, PRIMARY, 'The dark accent stays green');
        assert.notOk(
            `${CSS.common}${CSS.mobile}`.toLowerCase().includes('#315aef'),
            'Mobile styles do not use the isolated blue fallback',
        );
    } finally {
        frame.remove();
    }
});
