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
import eyeOpenedIcon from '../src/styles/img/eye-opened.svg';

const { test, module } = QUnit;

const COLORS = {
    white: 'rgb(255, 255, 255)',
    cardDark: 'rgb(61, 61, 61)',
    mainLight: 'rgb(61, 61, 61)',
    mainDark: 'rgb(228, 228, 228)',
    descriptionDark: 'rgb(210, 210, 210)',
    cancelBorder: 'rgb(109, 117, 126)',
    secondaryHoverLight: 'rgb(247, 247, 248)',
    secondaryHoverDark: 'rgb(91, 91, 91)',
    secondaryIconLight: 'rgb(127, 127, 127)',
    secondaryIconDark: 'rgb(192, 192, 192)',
    primary: 'rgb(103, 178, 121)',
    primaryHover: 'rgb(81, 159, 99)',
    sliderInactive: 'rgb(192, 192, 192)',
    ruleFieldLight: 'rgb(247, 247, 248)',
    ruleBorderLight: 'rgba(41, 45, 50, 0.1)',
};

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
 * Finds a style rule in a document.
 *
 * @param {Document} doc Dialog document.
 * @param {string} selectorText Exact selector text.
 * @param {string} [colorScheme] Optional dark color scheme.
 * @returns {CSSStyleRule|null} Last matching rule.
 */
const findStyleRule = (doc, selectorText, colorScheme = '') => {
    const matches = [];
    const visit = (rules, mediaText) => {
        Array.from(rules).forEach((rule) => {
            if (rule.type === CSSRule.MEDIA_RULE) {
                visit(rule.cssRules, rule.conditionText);
                return;
            }
            const mediaMatches = colorScheme
                ? mediaText.includes(`prefers-color-scheme: ${colorScheme}`)
                : mediaText === '';
            if (mediaMatches && rule.type === CSSRule.STYLE_RULE && rule.selectorText === selectorText) {
                matches.push(rule);
            }
        });
    };

    Array.from(doc.styleSheets).forEach((sheet) => {
        visit(sheet.cssRules, '');
    });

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
 * Asserts the computed open-eye pseudo-element and its action gap.
 *
 * @param {Object} assert QUnit assertion object.
 * @param {HTMLIFrameElement} frame Dialog iframe.
 * @param {Element} button Action button.
 * @param {string} expectedColor Expected semantic icon color.
 * @param {string} label Assertion label.
 */
const assertOpenEyeIcon = (assert, frame, button, expectedColor, label) => {
    const win = frame.contentWindow;
    const buttonStyle = win.getComputedStyle(button);
    const iconStyle = win.getComputedStyle(button, '::before');

    assert.strictEqual(iconStyle.width, '24px', `${label} icon is 24 px wide`);
    assert.strictEqual(iconStyle.height, '24px', `${label} icon is 24 px high`);
    assert.strictEqual(buttonStyle.columnGap, '8px', `${label} has an 8 px icon-to-text gap`);
    assert.ok(iconStyle.maskImage.includes(eyeOpenedIcon), `${label} uses the existing open-eye mask`);
    assert.strictEqual(iconStyle.color, expectedColor, `${label} uses the semantic icon color`);
    assert.strictEqual(iconStyle.backgroundColor, expectedColor, `${label} mask uses the semantic fill`);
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
 * Measures an element rectangle relative to the dialog card.
 *
 * @param {Element} main Dialog card.
 * @param {Element} element Element to measure.
 * @returns {Object} Relative position and rectangle dimensions.
 */
const getRelativeRect = (main, element) => {
    const mainRect = main.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    return {
        x: rect.left - mainRect.left,
        y: rect.top - mainRect.top,
        width: rect.width,
        height: rect.height,
    };
};

/**
 * Asserts selected values from an independently measured rectangle.
 *
 * @param {Object} assert QUnit assertion object.
 * @param {Element} main Dialog card.
 * @param {Element} element Element to measure.
 * @param {Object} expected Expected relative rectangle values.
 * @param {string} label Assertion label.
 */
const assertRelativeRect = (assert, main, element, expected, label) => {
    const actual = getRelativeRect(main, element);
    Object.keys(expected).forEach((property) => {
        assert.strictEqual(actual[property], expected[property], `${label}: ${property}`);
    });
};

/**
 * Shows a real Adjust view with a selectable element and a usable slider.
 *
 * @param {boolean} isAdvancedSettingsOpen Whether Advanced starts expanded.
 * @returns {Promise<Object>} Real view and selected element.
 */
const showDesktopAdjustment = async (isAdvancedSettingsOpen) => {
    const element = document.createElement('div');
    element.className = 'banner';
    element.appendChild(document.createElement('span'));
    document.getElementById('qunit-fixture').appendChild(element);
    selector.init(() => {});
    const view = await showDesktopView('showSliderMenu', [
        element,
        null,
        undefined,
        { isAdvancedSettingsOpen },
    ]);
    return { ...view, element };
};

module('desktop blocking UI');

test('choose renders the split heading, hint, close, and single cancel action', (assert) => {
    const doc = createTemplateDocument(HTML.selector_menu);
    const main = doc.querySelector('.main');
    const header = doc.querySelector('.head');
    const close = header.querySelector('button.main_close');
    const actions = doc.querySelectorAll('.foot .btn');

    assert.ok(main.classList.contains('main--blocking'), 'Choose uses blocking-only styles');
    assert.ok(main.classList.contains('main--choose'), 'Choose has its own state class');
    assert.strictEqual(doc.querySelectorAll('.head').length, 1, 'Choose has one heading area');
    assert.ok(close, 'Close is a native button in the header');
    assert.strictEqual(close.getAttribute('i18n-title'), 'assistant_close', 'Close has a localized name');
    assert.ok(
        header.querySelector('[i18n="assistant_select_element_title"]'),
        'The title has its own localization key',
    );
    assert.ok(
        header.querySelector('[i18n="assistant_select_element_hint"]'),
        'The hint has its own localization key',
    );
    assert.strictEqual(header.querySelector('#adg-back'), null, 'Choose has no Back control');
    assert.strictEqual(doc.querySelector('.btn-another-el, #select-another-element'), null, 'Reselect is removed');
    assert.strictEqual(actions.length, 1, 'Cancel is the only bottom action');
    assert.strictEqual(actions[0].id, 'cancel-select-mode', 'The bottom action is Cancel');
    assert.strictEqual(actions[0].className, 'btn btn-default', 'Cancel uses the secondary style');
});

test('choose uses compact shell typography and action metrics', async (assert) => {
    const { ctrl, frame } = await showDesktopView('showSelectorMenu');

    try {
        const doc = frame.contentDocument;
        const win = frame.contentWindow;
        applyColorSchemeRules(frame, 'light');
        const main = doc.querySelector('.main');
        const header = doc.querySelector('.head');
        const footer = doc.querySelector('.foot');
        const title = doc.querySelector('.head_title');
        const hint = doc.querySelector('.head_text');
        const cancel = doc.getElementById('cancel-select-mode');
        const mainStyle = win.getComputedStyle(main);
        const headerStyle = win.getComputedStyle(header);
        const footerStyle = win.getComputedStyle(footer);
        const titleStyle = win.getComputedStyle(title);
        const hintStyle = win.getComputedStyle(hint);
        const closeStyle = win.getComputedStyle(doc.querySelector('.main_close'));
        const cancelStyle = win.getComputedStyle(cancel);
        const dividerStyle = win.getComputedStyle(header, '::after');

        assert.strictEqual(frame.style.width, '400px', 'The frame is 400 px wide');
        assert.strictEqual(main.getBoundingClientRect().height, 143, 'The English Choose card is 143 px high');
        assert.strictEqual(frame.getBoundingClientRect().height, 143, 'The real frame contains the 143 px card');
        assert.strictEqual(
            title.textContent,
            'Click an element you want to block',
            'The English title fixture is active',
        );
        assert.strictEqual(
            hint.textContent,
            'AdGuard will create a user rule for it',
            'The English hint fixture is active',
        );
        assertRelativeRect(assert, main, header, { y: 16, height: 55 }, 'Choose header');
        assertRelativeRect(assert, main, footer, { y: 71, height: 56 }, 'Choose footer');
        assertRelativeRect(assert, main, hint, { height: 24 }, 'Choose hint');
        assertRelativeRect(assert, main, cancel, {
            x: 16,
            y: 87,
            width: 178,
            height: 40,
        }, 'Choose Cancel');
        ['Top', 'Right', 'Bottom', 'Left'].forEach((side) => {
            assert.strictEqual(mainStyle[`padding${side}`], '16px', `Shell padding ${side} is 16 px`);
        });
        assert.strictEqual(mainStyle.justifyContent, 'flex-start', 'Choose content starts at the top');
        assert.strictEqual(headerStyle.paddingTop, '0px', 'Choose header has no extra top padding');
        assert.strictEqual(headerStyle.paddingRight, '32px', 'Choose header leaves room for Close');
        assert.strictEqual(headerStyle.paddingBottom, '0px', 'Choose header has no bottom padding');
        assert.strictEqual(headerStyle.paddingLeft, '0px', 'Choose header starts at the card padding');
        assert.strictEqual(footerStyle.justifyContent, 'flex-start', 'Choose footer aligns Cancel to the start');
        assert.strictEqual(footerStyle.paddingTop, '16px', 'Choose footer has 16 px top padding');
        assert.strictEqual(footerStyle.paddingBottom, '0px', 'Choose footer has no extra bottom padding');
        assert.strictEqual(hintStyle.minHeight, '24px', 'Choose hint has a 24 px minimum height');
        assert.strictEqual(mainStyle.borderTopLeftRadius, '8px', 'The shell has an 8 px radius');
        assert.strictEqual(mainStyle.backgroundColor, COLORS.white, 'The light card is white');
        assert.strictEqual(titleStyle.fontFamily, '"Roboto Flex", Roboto, Arial, sans-serif', 'Roboto Flex is first');
        assert.strictEqual(titleStyle.fontSize, '18px', 'Choose title is 18 px');
        assert.strictEqual(titleStyle.fontWeight, '600', 'Choose title is semibold');
        assert.strictEqual(titleStyle.lineHeight, '27px', 'Choose title line height is 1.5');
        assert.strictEqual(hintStyle.fontSize, '14px', 'Choose hint is 14 px');
        assert.strictEqual(hintStyle.fontWeight, '400', 'Choose hint has regular weight');
        assert.strictEqual(hintStyle.lineHeight, '21px', 'Choose hint line height is 1.5');
        assert.strictEqual(closeStyle.width, '24px', 'Close icon is 24 px wide');
        assert.strictEqual(closeStyle.height, '24px', 'Close icon is 24 px high');
        assert.strictEqual(cancelStyle.height, '40px', 'Cancel is 40 px high');
        assert.strictEqual(cancelStyle.fontSize, '14px', 'Action text is 14 px');
        assert.strictEqual(cancelStyle.fontWeight, '400', 'Cancel has regular weight');
        assert.strictEqual(cancelStyle.lineHeight, '18.2px', 'Action line height is 1.3');
        assert.strictEqual(cancelStyle.paddingLeft, '24px', 'Action has 24 px left padding');
        assert.strictEqual(cancelStyle.paddingRight, '24px', 'Action has 24 px right padding');
        assert.strictEqual(cancelStyle.borderTopLeftRadius, '8px', 'Action has an 8 px radius');
        assert.strictEqual(dividerStyle.display, 'none', 'The heading divider is removed');
    } finally {
        cleanupDesktopView(ctrl);
    }
});

test('secondary cancel uses neutral default and light hover colors', async (assert) => {
    const frame = await createDialogFrame(HTML.selector_menu);

    try {
        applyColorSchemeRules(frame, 'light');
        const doc = frame.contentDocument;
        const cancel = doc.getElementById('cancel-select-mode');
        const cancelStyle = frame.contentWindow.getComputedStyle(cancel);
        const cancelRule = findStyleRule(doc, '.main--choose #cancel-select-mode');
        const hoverRule = findStyleRule(doc, '.main--blocking .btn-default:hover');

        assert.strictEqual(cancelStyle.backgroundColor, COLORS.white, 'Cancel has a white background');
        assert.strictEqual(cancelStyle.borderTopColor, COLORS.cancelBorder, 'Cancel uses the neutral border');
        assert.ok(cancelRule, 'The neutral Choose border has its own rule');
        if (cancelRule) {
            assert.strictEqual(
                serializeColor(frame, cancelRule.style.borderColor),
                COLORS.cancelBorder,
                'The scoped rule uses the Figma neutral border',
            );
        }
        assert.ok(hoverRule, 'The secondary hover is scoped to blocking views');
        if (hoverRule) {
            assert.strictEqual(
                serializeColor(frame, hoverRule.style.backgroundColor),
                COLORS.secondaryHoverLight,
                'The light secondary hover uses the Figma color',
            );
        }
    } finally {
        frame.remove();
    }
});

test('desktop dark theme preserves card text and secondary hover tokens', async (assert) => {
    const frame = await createDialogFrame(HTML.selector_menu);

    try {
        applyColorSchemeRules(frame, 'light');
        const doc = frame.contentDocument;
        const win = frame.contentWindow;
        const lightHoverRule = findStyleRule(doc, '.main--blocking .btn-default:hover');

        assert.strictEqual(
            win.getComputedStyle(doc.querySelector('.main')).backgroundColor,
            COLORS.white,
            'The light card token remains white',
        );
        assert.strictEqual(
            win.getComputedStyle(doc.querySelector('.head_title')).color,
            COLORS.mainLight,
            'The light main text token remains intact',
        );
        const lightCancelStyle = win.getComputedStyle(doc.getElementById('cancel-select-mode'));
        assert.strictEqual(lightCancelStyle.backgroundColor, COLORS.white, 'The light Cancel background remains white');
        assert.strictEqual(
            lightCancelStyle.borderTopColor,
            COLORS.cancelBorder,
            'The light Cancel border remains neutral',
        );
        assert.ok(lightHoverRule, 'The light secondary hover rule exists');
        if (lightHoverRule) {
            assert.strictEqual(
                serializeColor(frame, lightHoverRule.style.backgroundColor),
                COLORS.secondaryHoverLight,
                'The light secondary hover remains intact',
            );
        }

        applyColorSchemeRules(frame, 'dark');

        assert.strictEqual(
            win.getComputedStyle(doc.querySelector('.main')).backgroundColor,
            COLORS.cardDark,
            'The dark card token is preserved',
        );
        assert.strictEqual(
            win.getComputedStyle(doc.querySelector('.head_title')).color,
            COLORS.mainDark,
            'The dark main text token is preserved',
        );
        assert.strictEqual(
            win.getComputedStyle(doc.querySelector('.head_text')).color,
            COLORS.descriptionDark,
            'The dark description text token is preserved',
        );

        const darkHoverRule = findStyleRule(doc, '.main--blocking .btn-default:hover', 'dark');
        assert.ok(darkHoverRule, 'The dark secondary hover is scoped to blocking views');
        if (darkHoverRule) {
            assert.strictEqual(
                serializeColor(frame, darkHoverRule.style.backgroundColor),
                COLORS.secondaryHoverDark,
                'The dark secondary hover token is preserved',
            );
        }
    } finally {
        frame.remove();
    }
});

test('detailed view retains its legacy width and action colors', async (assert) => {
    const { ctrl, frame } = await showDesktopView('showDetailedMenu');

    try {
        applyColorSchemeRules(frame, 'light');
        const doc = frame.contentDocument;
        const main = doc.querySelector('.main');
        const menuButton = doc.querySelector('.menu__btn');
        const menuHoverRule = findStyleRule(doc, '.menu__btn:hover');
        const scopedButtonRule = findStyleRule(doc, '.main--blocking .btn');

        assert.strictEqual(frame.style.width, '320px', 'Detailed retains its 320 px frame');
        assert.strictEqual(
            frame.contentWindow.getComputedStyle(menuButton).backgroundColor,
            'rgba(0, 0, 0, 0)',
            'Detailed action default background is unchanged',
        );
        assert.ok(menuHoverRule, 'The legacy Detailed hover rule remains');
        if (menuHoverRule) {
            assert.strictEqual(
                serializeColor(frame, menuHoverRule.style.backgroundColor),
                'rgba(104, 188, 113, 0.2)',
                'Detailed action hover color is unchanged',
            );
        }
        assert.ok(scopedButtonRule, 'Compact action styles exist for blocking views');
        if (scopedButtonRule) {
            assert.strictEqual(scopedButtonRule.style.height, '40px', 'The scoped action is compact');
        }
        assert.notOk(main.matches('.main--blocking'), 'Blocking selectors do not match Detailed');
        assert.strictEqual(doc.querySelector('.main--blocking .btn'), null, 'No compact action enters Detailed');
    } finally {
        cleanupDesktopView(ctrl);
    }
});

test('settings view retains its legacy width and old-button colors', async (assert) => {
    await new Promise((resolve) => {
        settings.loadSettings(resolve);
    });
    const { ctrl, frame } = await showDesktopView('showSettingsMenu');

    try {
        applyColorSchemeRules(frame, 'light');
        const doc = frame.contentDocument;
        const win = frame.contentWindow;
        const main = doc.querySelector('.main');
        const defaultStyle = win.getComputedStyle(doc.querySelector('.old-btn-default'));
        const primaryStyle = win.getComputedStyle(doc.querySelector('.old-btn-primary'));
        const defaultHoverRule = findStyleRule(doc, '.old-btn-default:hover');
        const primaryHoverRule = findStyleRule(doc, '.old-btn-primary:hover');
        const scopedButtonRule = findStyleRule(doc, '.main--blocking .btn');

        assert.strictEqual(frame.style.width, '400px', 'Settings retains its literal 400 px frame');
        assert.strictEqual(defaultStyle.backgroundColor, 'rgb(88, 89, 91)', 'Old default is unchanged');
        assert.strictEqual(primaryStyle.backgroundColor, 'rgb(54, 186, 83)', 'Old primary is unchanged');
        assert.ok(defaultHoverRule, 'The old default hover rule remains');
        if (defaultHoverRule) {
            assert.strictEqual(
                serializeColor(frame, defaultHoverRule.style.backgroundColor),
                'rgb(113, 114, 117)',
                'Old default hover is unchanged',
            );
        }
        assert.ok(primaryHoverRule, 'The old primary hover rule remains');
        if (primaryHoverRule) {
            assert.strictEqual(
                serializeColor(frame, primaryHoverRule.style.backgroundColor),
                'rgb(48, 166, 74)',
                'Old primary hover is unchanged',
            );
        }
        assert.ok(scopedButtonRule, 'Compact action styles exist for blocking views');
        assert.notOk(main.matches('.main--blocking'), 'Blocking selectors do not match Settings');
        assert.strictEqual(doc.querySelector('.main--blocking .btn'), null, 'No compact action enters Settings');
    } finally {
        cleanupDesktopView(ctrl);
    }
});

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
});

test('choose cancel and close exit without saving', async (assert) => {
    await exerciseChooseControl(assert, '#cancel-select-mode', true);
    await exerciseChooseControl(assert, '.main_close', false);
});

test('adjust renders one combined heading, back, close, and two actions', (assert) => {
    const doc = createTemplateDocument(HTML.slider_menu);
    localizeDocument(doc);

    const main = doc.querySelector('.main');
    const header = doc.querySelector('.head');
    const back = header.querySelector('#adg-back');
    const close = header.querySelector('button.main_close');
    const heading = header.querySelector('.head_title');
    const actions = doc.querySelectorAll('.foot--slider .btn');

    assert.ok(main.classList.contains('main--blocking'), 'Adjust uses blocking-only styles');
    assert.ok(main.classList.contains('main--adjust'), 'Adjust has its own state class');
    assert.strictEqual(doc.querySelectorAll('.head').length, 1, 'Adjust has one heading area');
    assert.ok(back, 'Back is in the header');
    assert.strictEqual(back && back.tagName, 'BUTTON', 'Back is a native button');
    assert.strictEqual(back && back.getAttribute('i18n-title'), 'assistant_back', 'Back has a localized name');
    assert.ok(close, 'Close is a native button in the header');
    assert.strictEqual(close && close.getAttribute('i18n-title'), 'assistant_close', 'Close has a localized name');
    assert.strictEqual(doc.querySelectorAll('.head_title').length, 1, 'Adjust has one combined heading');
    assert.strictEqual(heading.getAttribute('i18n'), 'assistant_block_area', 'The heading uses its own locale key');
    assert.strictEqual(heading.textContent, 'Select an area to block', 'The combined heading is localized');
    assert.strictEqual(header.querySelector('.head_text'), null, 'The separate heading instruction is removed');
    assert.strictEqual(
        doc.querySelector('.element-rule_text--slider, [i18n="assistant_slider_explain"]'),
        null,
        'The separate slider instruction is removed',
    );
    assert.strictEqual(actions.length, 2, 'Only Block and Preview remain in the bottom row');
    assert.strictEqual(actions[0].id, 'adg-accept', 'Block is the first action');
    assert.strictEqual(actions[1].id, 'adg-preview', 'Preview is the second action');
    assert.strictEqual(doc.querySelectorAll('#adg-accept').length, 1, 'Duplicate mobile actions are removed');
    assert.strictEqual(
        doc.querySelector('#adg-cancel, .btn-another-el'),
        null,
        'The bottom reselect action is removed',
    );
    assert.strictEqual(
        doc.getElementById('ExtendedSettingsTextMobile'),
        null,
        'The duplicate mobile toggle is removed',
    );
});

test('collapsed adjust uses the exact English geometry in a real frame', async (assert) => {
    const { ctrl, frame, element } = await showDesktopAdjustment(false);

    try {
        await waitForAnimationFrame();
        const doc = frame.contentDocument;
        const win = frame.contentWindow;
        const main = doc.querySelector('.main');
        const header = doc.querySelector('.head');
        const slider = doc.getElementById('slider');
        const toggle = doc.getElementById('ExtendedSettingsText');
        const footer = doc.querySelector('.foot--slider');
        const mainStyle = win.getComputedStyle(main);
        const headerStyle = win.getComputedStyle(header);
        const sliderStyle = win.getComputedStyle(slider);
        const toggleStyle = win.getComputedStyle(toggle);
        const footerStyle = win.getComputedStyle(footer);

        assert.strictEqual(
            doc.querySelector('.head_title').textContent,
            'Select an area to block',
            'The English Adjust fixture is active',
        );
        assert.strictEqual(
            main.getBoundingClientRect().height,
            194,
            'The collapsed English Adjust card is 194 px high',
        );
        assert.strictEqual(frame.getBoundingClientRect().height, 194, 'The real frame contains the 194 px card');
        assert.strictEqual(mainStyle.justifyContent, 'flex-start', 'Adjust content starts at the top');
        assert.strictEqual(
            win.getComputedStyle(doc.querySelector('.head_title')).fontWeight,
            '600',
            'Adjust title remains semibold',
        );
        assert.strictEqual(mainStyle.paddingBottom, '16px', 'Adjust retains 16 px bottom padding');
        assert.strictEqual(headerStyle.paddingTop, '0px', 'Adjust header has no extra top padding');
        assert.strictEqual(headerStyle.paddingRight, '32px', 'Adjust header leaves room for Close');
        assert.strictEqual(headerStyle.paddingBottom, '0px', 'Adjust header has no bottom padding');
        assert.strictEqual(headerStyle.paddingLeft, '32px', 'Adjust header leaves room for Back');
        assertRelativeRect(assert, main, header, { y: 16, height: 24 }, 'Adjust header');
        assertRelativeRect(assert, main, slider, { y: 48, height: 34 }, 'Adjust slider');
        assert.strictEqual(sliderStyle.marginTop, '8px', 'The slider has 8 px top margin');
        assert.strictEqual(sliderStyle.paddingTop, '8px', 'The slider has 8 px top padding');
        assert.strictEqual(sliderStyle.paddingBottom, '8px', 'The slider has 8 px bottom padding');
        assertRelativeRect(assert, main, toggle, { y: 90, height: 32 }, 'Advanced toggle');
        assert.strictEqual(toggleStyle.marginTop, '8px', 'The Advanced toggle has 8 px top margin');
        assert.strictEqual(toggleStyle.fontWeight, '400', 'The Advanced toggle has regular weight');
        assert.strictEqual(toggleStyle.paddingTop, '4px', 'The Advanced toggle has 4 px top padding');
        assert.strictEqual(toggleStyle.paddingBottom, '4px', 'The Advanced toggle has 4 px bottom padding');
        assertRelativeRect(assert, main, footer, { y: 122, height: 56 }, 'Adjust footer');
        assert.strictEqual(footerStyle.paddingTop, '16px', 'Adjust footer has 16 px top padding');
        assert.strictEqual(footerStyle.paddingBottom, '0px', 'Adjust footer has no extra bottom padding');
        footer.querySelectorAll('.btn').forEach((action) => {
            assertRelativeRect(assert, main, action, { y: 138, height: 40 }, 'Adjust action');
        });
    } finally {
        cleanupDesktopView(ctrl);
        element.remove();
    }
});

test('advanced with two options uses the exact English geometry in a real frame', async (assert) => {
    const { ctrl, frame, element } = await showDesktopAdjustment(true);

    try {
        await waitForAnimationFrame();
        const doc = frame.contentDocument;
        const win = frame.contentWindow;
        const main = doc.querySelector('.main');
        const header = doc.querySelector('.head');
        const slider = doc.getElementById('slider');
        const toggle = doc.getElementById('ExtendedSettingsText');
        const panel = doc.getElementById('advanced-settings');
        const footer = doc.querySelector('.foot--slider');
        const ruleField = doc.querySelector('.element-rule_rule-field');
        const mainStyle = win.getComputedStyle(main);
        const footerStyle = win.getComputedStyle(footer);
        const visibleRows = Array.from(panel.querySelectorAll('.element-rule_fieldset'))
            .filter((row) => win.getComputedStyle(row).display !== 'none');

        assert.strictEqual(
            doc.querySelector('.head_title').textContent,
            'Select an area to block',
            'The English Advanced fixture is active',
        );
        assert.deepEqual(
            visibleRows.map((row) => row.id),
            ['one-domain-checkbox-block', 'block-similar-checkbox-block'],
            'Exactly the two English fixture options are visible',
        );
        assert.deepEqual(
            visibleRows.map((row) => row.querySelector('.form-ui-txt').textContent),
            ['Apply the rule to all websites', 'Block similar'],
            'The two visible options use the English fixture text',
        );
        assert.strictEqual(
            main.getBoundingClientRect().height,
            314,
            'The two-option English Advanced card is 314 px high',
        );
        assert.strictEqual(frame.getBoundingClientRect().height, 314, 'The real frame contains the 314 px card');
        assert.strictEqual(mainStyle.justifyContent, 'flex-start', 'Advanced content starts at the top');
        assert.strictEqual(mainStyle.paddingBottom, '16px', 'Advanced retains 16 px bottom padding');
        assertRelativeRect(assert, main, header, { y: 16, height: 24 }, 'Advanced header');
        assertRelativeRect(assert, main, slider, { y: 48, height: 34 }, 'Advanced slider');
        assertRelativeRect(assert, main, toggle, { y: 90, height: 32 }, 'Expanded Advanced toggle');
        assertRelativeRect(assert, main, panel, { y: 122, height: 120 }, 'Advanced options panel');
        visibleRows.forEach((row, index) => {
            assertRelativeRect(assert, main, row, { y: 122 + (index * 28), height: 28 }, `Advanced row ${index + 1}`);
        });
        assertRelativeRect(assert, main, ruleField, { y: 186, height: 56 }, 'Advanced rule field');
        assert.strictEqual(win.getComputedStyle(ruleField).marginTop, '8px', 'The rule field has an 8 px gap');
        assertRelativeRect(assert, main, footer, { y: 242, height: 56 }, 'Advanced footer');
        assert.strictEqual(footerStyle.paddingTop, '16px', 'Advanced footer has 16 px top padding');
        assert.strictEqual(footerStyle.paddingBottom, '0px', 'Advanced footer has no extra bottom padding');
        footer.querySelectorAll('.btn').forEach((action) => {
            assertRelativeRect(assert, main, action, { y: 258, height: 40 }, 'Advanced action');
        });
    } finally {
        cleanupDesktopView(ctrl);
        element.remove();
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

test('block and preview use assigned action classes and colors', async (assert) => {
    const frame = await createDialogFrame(HTML.slider_menu);

    try {
        const doc = frame.contentDocument;
        const win = frame.contentWindow;
        localizeDocument(doc);
        applyColorSchemeRules(frame, 'light');
        const block = doc.querySelector('.foot--slider #adg-accept');
        const preview = doc.querySelector('.foot--slider #adg-preview');
        const primaryHoverRule = findStyleRule(doc, '.main--blocking .btn-active:hover');
        const secondaryHoverRule = findStyleRule(doc, '.main--blocking .btn-default:hover');
        const actionRowRule = findStyleRule(doc, '.main--adjust .foot--slider');
        const actionRule = findStyleRule(doc, '.main--adjust .foot--slider .btn');

        assert.strictEqual(block.className, 'btn btn-active', 'Block uses the primary action class');
        assert.strictEqual(preview.className, 'btn btn-default', 'Preview uses the secondary action class');
        assert.strictEqual(block.textContent, 'Block', 'Block keeps its localized text');
        assert.strictEqual(preview.textContent, 'Preview', 'Preview keeps its localized text');
        assert.strictEqual(win.getComputedStyle(block).fontWeight, '400', 'Block has regular weight');
        assert.strictEqual(win.getComputedStyle(preview).fontWeight, '400', 'Preview has regular weight');
        assertOpenEyeIcon(assert, frame, preview, COLORS.secondaryIconLight, 'Light Preview');
        assert.strictEqual(win.getComputedStyle(block).backgroundColor, COLORS.primary, 'Block uses the green default');
        assert.strictEqual(
            win.getComputedStyle(preview).backgroundColor,
            COLORS.white,
            'Preview uses the white default',
        );
        assert.strictEqual(
            win.getComputedStyle(preview).borderTopColor,
            COLORS.mainLight,
            'Preview keeps its dark border',
        );
        assert.ok(primaryHoverRule, 'The primary hover is scoped to blocking views');
        if (primaryHoverRule) {
            assert.strictEqual(
                serializeColor(frame, primaryHoverRule.style.backgroundColor),
                COLORS.primaryHover,
                'Block uses the green hover',
            );
        }
        assert.ok(secondaryHoverRule, 'The secondary hover is scoped to blocking views');
        if (secondaryHoverRule) {
            assert.strictEqual(
                serializeColor(frame, secondaryHoverRule.style.backgroundColor),
                COLORS.secondaryHoverLight,
                'Preview uses the light secondary hover',
            );
        }
        assert.ok(actionRowRule, 'Adjust has its own action-row rule');
        if (actionRowRule) {
            assert.strictEqual(actionRowRule.style.columnGap, '12px', 'The action-row gap is 12 px');
        }
        assert.ok(actionRule, 'Adjust has its own equal-width action rule');
        if (actionRule) {
            assert.strictEqual(actionRule.style.flexGrow, '1', 'Actions grow equally');
            assert.strictEqual(actionRule.style.flexBasis, '0%', 'Actions have an equal zero basis');
        }

        applyColorSchemeRules(frame, 'dark');
        assertOpenEyeIcon(assert, frame, preview, COLORS.secondaryIconDark, 'Dark Preview');
        assert.strictEqual(preview.textContent, 'Preview', 'Theme changes preserve the localized Preview text');
    } finally {
        frame.remove();
    }
});

test('slider renders twelve compact segments and keeps endpoint selection', async (assert) => {
    const frame = await createDialogFrame(HTML.slider_menu);

    try {
        const doc = frame.contentDocument;
        const trackRule = findStyleRule(doc, '.adg-slide_track');
        const tickRule = findStyleRule(doc, '.main--adjust .adg-slide_tick');
        applyColorSchemeRules(frame, 'light');
        const win = frame.contentWindow;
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
        assert.strictEqual(
            win.getComputedStyle(ticks[0]).backgroundColor,
            COLORS.sliderInactive,
            'Inactive segments are gray',
        );

        slider.querySelector('.adg-slide_clue--max').click();

        assert.strictEqual(sliderWidget.getValue(), 5, 'Max retains the existing value contract');
        assert.strictEqual(
            slider.querySelectorAll('.adg-slide_tick--active').length,
            12,
            'Max activates all twelve segments',
        );
        assert.strictEqual(
            win.getComputedStyle(slider.querySelector('.adg-slide_tick--active')).backgroundColor,
            COLORS.primary,
            'Active segments are green',
        );
        assert.ok(trackRule, 'The base track declares the compact gap');
        if (trackRule) {
            assert.strictEqual(trackRule.style.columnGap, '4px', 'Segments have 4 px gaps');
        }
        assert.strictEqual(win.getComputedStyle(ticks[0]).height, '4px', 'Segments are 4 px high');
        assert.ok(tickRule, 'The compact segment radius has a scoped rule');
        if (tickRule) {
            assert.strictEqual(tickRule.style.borderRadius, '16px', 'Segments have a 16 px radius');
        }
        const handleStyle = win.getComputedStyle(slider.querySelector('.adg-slide_handle'));
        assert.strictEqual(handleStyle.width, '24px', 'The thumb is 24 px wide');
        assert.strictEqual(handleStyle.height, '24px', 'The thumb is 24 px high');
    } finally {
        frame.remove();
    }
});

test('slider labels and advanced chevron use compact metrics', async (assert) => {
    const frame = await createDialogFrame(HTML.slider_menu);

    try {
        const doc = frame.contentDocument;
        const labelRule = findStyleRule(doc, '.main--adjust .adg-slide_clue');
        const toggleRule = findStyleRule(doc, '.main--adjust .element-rule_expand-link');
        const chevronRule = findStyleRule(doc, '.main--adjust .element-rule_expand-link_arr');

        assert.ok(labelRule, 'Slider labels have a compact scoped rule');
        if (labelRule) {
            assert.strictEqual(labelRule.style.fontSize, '12px', 'Slider labels are 12 px');
            assert.strictEqual(labelRule.style.fontWeight, '600', 'Slider labels are semibold');
            assert.strictEqual(labelRule.style.lineHeight, '1.5', 'Slider label line height is 1.5');
        }
        assert.ok(toggleRule, 'The Advanced toggle has a compact scoped rule');
        if (toggleRule) {
            assert.strictEqual(toggleRule.style.fontSize, '12px', 'Advanced toggle text is 12 px');
        }
        assert.ok(chevronRule, 'The Advanced chevron has a compact scoped rule');
        if (chevronRule) {
            assert.strictEqual(chevronRule.style.width, '24px', 'The chevron is 24 px wide');
            assert.strictEqual(chevronRule.style.height, '24px', 'The chevron is 24 px high');
        }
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
            onValueChanged(value) {
                changedValues.push(value);
            },
        });
        await waitForAnimationFrame();

        const handle = doc.querySelector('.adg-slide_handle');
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

test('advanced keeps conditional reference and similar options with compact checkbox rows', async (assert) => {
    const referenceUrl = 'https://cdn.example.com/banner.png';
    const harness = await createSliderHarness({
        singleNode: true,
        includeStyles: true,
        referenceUrl,
        options: { isAdvancedSettingsOpen: true },
    });

    try {
        const doc = harness.frame.contentDocument;
        const win = harness.frame.contentWindow;
        localizeDocument(doc);
        applyColorSchemeRules(harness.frame, 'light');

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
            const rowStyle = win.getComputedStyle(block);
            const labelStyle = win.getComputedStyle(block.querySelector('.form-ui'));
            const textStyle = win.getComputedStyle(block.querySelector('.form-ui-txt'));

            assert.strictEqual(rowStyle.display, 'block', `${label} is offered`);
            assert.strictEqual(block.querySelector('.form-ui-txt').textContent, label, `${label} is localized`);
            assert.strictEqual(rowStyle.height, '28px', `${label} row is 28 px high`);
            assert.strictEqual(rowStyle.paddingTop, '2px', `${label} row has 2 px top padding`);
            assert.strictEqual(rowStyle.paddingBottom, '2px', `${label} row has 2 px bottom padding`);
            assert.strictEqual(labelStyle.columnGap, '8px', `${label} has an 8 px icon-to-label gap`);
            assert.strictEqual(textStyle.fontSize, '12px', `${label} text is 12 px`);
            assert.strictEqual(textStyle.fontWeight, '400', `${label} text has regular weight`);
            block.querySelectorAll('.form-ui-icon').forEach((icon) => {
                const iconStyle = win.getComputedStyle(icon);
                assert.strictEqual(iconStyle.width, '24px', `${label} icon is 24 px wide`);
                assert.strictEqual(iconStyle.height, '24px', `${label} icon is 24 px high`);
            });
        });

        const compactRowRule = findStyleRule(doc, '.main--adjust .element-rule_fieldset');
        assert.ok(compactRowRule, 'Compact checkbox rows have a scoped rule');
        if (compactRowRule) {
            assert.strictEqual(compactRowRule.style.minHeight, '28px', 'The compact row minimum is 28 px');
            assert.strictEqual(compactRowRule.style.height, '', 'The compact row has no fixed height');
        }

        const domainBlock = doc.getElementById('one-domain-checkbox-block');
        const domainText = domainBlock.querySelector('.form-ui-txt');
        domainText.textContent = `${domainText.textContent} `.repeat(12);
        assert.ok(
            domainBlock.getBoundingClientRect().height > 28,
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
        const rule = doc.getElementById('filter-rule');
        const longRule = `example.com##${Array.from(
            { length: 32 },
            (unused, index) => `.long-rule-class-${index}`,
        ).join('')}`;

        assert.strictEqual(rule.tagName, 'TEXTAREA', 'The rule editor is a textarea');
        assert.strictEqual(rule.getAttribute('rows'), '2', 'The rule editor has two rows');
        assert.strictEqual(rule.getAttribute('wrap'), 'soft', 'The rule editor uses soft wrapping');
        assert.notOk(rule.readOnly, 'The rule editor is editable');
        assert.notOk(rule.disabled, 'The rule editor is enabled');

        rule.value = longRule;
        rule.dispatchEvent(new win.Event('input', { bubbles: true }));
        assert.strictEqual(rule.value, longRule, 'A long edited rule stays intact');

        const ruleStyle = win.getComputedStyle(rule);
        assert.strictEqual(ruleStyle.whiteSpace, 'pre-wrap', 'Rule text wraps without adding line separators');
        assert.strictEqual(ruleStyle.overflowWrap, 'anywhere', 'An unbroken rule can wrap inside the field');
        assert.strictEqual(ruleStyle.minHeight, '56px', 'The rule field is at least 56 px high');
        assert.strictEqual(ruleStyle.borderTopLeftRadius, '8px', 'The rule field has an 8 px radius');
        assert.strictEqual(ruleStyle.paddingTop, '8px', 'The rule field has 8 px top padding');
        assert.strictEqual(ruleStyle.paddingBottom, '8px', 'The rule field has 8 px bottom padding');
        assert.strictEqual(ruleStyle.paddingLeft, '16px', 'The rule field has 16 px left padding');
        assert.strictEqual(ruleStyle.paddingRight, '16px', 'The rule field has 16 px right padding');
        assert.strictEqual(ruleStyle.fontSize, '12px', 'Rule text is 12 px');
        assert.strictEqual(ruleStyle.fontWeight, '400', 'Rule text has regular weight');
        assert.strictEqual(ruleStyle.lineHeight, '15.6px', 'Rule text line height is 1.3');

        const focusRule = findStyleRule(
            doc,
            '.main--adjust textarea#filter-rule.form-control:focus-visible',
            'light',
        );
        assert.ok(focusRule, 'Keyboard focus has a scoped accent outline');
        if (focusRule) {
            assert.strictEqual(focusRule.style.outlineWidth, '2px', 'The focus outline is 2 px wide');
            assert.strictEqual(focusRule.style.outlineStyle, 'solid', 'The focus outline is solid');
            assert.strictEqual(focusRule.style.outlineOffset, '2px', 'The focus outline has a 2 px offset');
            assert.strictEqual(
                serializeColor(harness.frame, focusRule.style.outlineColor),
                COLORS.primary,
                'The focus outline uses the accent token',
            );
        }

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

test('advanced removes the legacy rule control and below-action link', (assert) => {
    const doc = createTemplateDocument(HTML.slider_menu);
    const rule = doc.querySelector('textarea#filter-rule');
    const actions = doc.querySelector('.foot--slider');

    assert.ok(rule, 'The textarea rule control is present');
    assert.strictEqual(
        doc.querySelector('input#filter-rule.form-control[type="text"]'),
        null,
        'The legacy text input is absent',
    );
    assert.strictEqual(
        doc.querySelector('.foot--slider > #adg-cancel.btn-another-el'),
        null,
        'The legacy below-action control is absent',
    );
    assert.strictEqual(
        doc.querySelector('#advanced-settings .tooltip, #advanced-settings [data-title]'),
        null,
        'The rule tooltip and its data attribute are absent',
    );
    assert.strictEqual(actions.querySelector('a'), null, 'No link is inside the action row');
    assert.strictEqual(
        doc.querySelector('.foot--slider ~ a, .foot--slider ~ * a'),
        null,
        'No link follows the action row',
    );
});

test('copy writes the complete edited rule', async (assert) => {
    const harness = await createSliderHarness({ singleNode: true });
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
    } finally {
        restoreClipboard();
        harness.cleanup();
    }
});

test('copy falls back when the async clipboard is unavailable', async (assert) => {
    const harness = await createSliderHarness({ singleNode: true });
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
    } finally {
        restoreExecCommand();
        restoreClipboard();
        harness.cleanup();
    }
});

test('advanced actions use sixteen pixel gaps and equal widths', async (assert) => {
    const harness = await createSliderHarness({
        singleNode: true,
        includeStyles: true,
        options: { isAdvancedSettingsOpen: true },
    });

    try {
        const doc = harness.frame.contentDocument;
        const win = harness.frame.contentWindow;
        applyColorSchemeRules(harness.frame, 'light');

        const actions = doc.querySelector('.foot--slider');
        const buttons = actions.querySelectorAll('.btn');
        const actionRowRule = findStyleRule(doc, '.main--advanced-open .foot--slider');
        const ruleStyle = win.getComputedStyle(doc.getElementById('filter-rule'));
        const copy = doc.getElementById('copy-rule');

        assert.ok(actionRowRule, 'The expanded state has its own action-row rule');
        if (actionRowRule) {
            assert.strictEqual(actionRowRule.style.columnGap, '16px', 'The expanded action-row gap is 16 px');
        }
        assert.strictEqual(win.getComputedStyle(actions).columnGap, '16px', 'The expanded action row uses the gap');
        assert.strictEqual(buttons.length, 2, 'Block and Preview stay in one row');
        assert.strictEqual(
            buttons[0].getBoundingClientRect().width,
            buttons[1].getBoundingClientRect().width,
            'Block and Preview have equal widths',
        );
        assert.strictEqual(ruleStyle.backgroundColor, COLORS.ruleFieldLight, 'The light rule field uses its fill');
        assert.strictEqual(ruleStyle.borderTopColor, COLORS.ruleBorderLight, 'The light rule field uses its border');
        assert.ok(copy, 'Copy is present in the expanded state');
        if (copy) {
            const copyStyle = win.getComputedStyle(copy.querySelector('svg'));
            assert.strictEqual(copyStyle.width, '24px', 'The Copy icon is 24 px wide');
            assert.strictEqual(copyStyle.height, '24px', 'The Copy icon is 24 px high');
        }

        applyColorSchemeRules(harness.frame, 'dark');
        const darkRuleStyle = win.getComputedStyle(doc.getElementById('filter-rule'));
        assert.strictEqual(darkRuleStyle.backgroundColor, COLORS.cardDark, 'The dark input fill is preserved');
        assert.strictEqual(darkRuleStyle.color, COLORS.mainDark, 'The dark input text is preserved');
        assert.strictEqual(
            darkRuleStyle.borderTopColor,
            COLORS.secondaryHoverDark,
            'The dark input border is preserved',
        );
        assert.strictEqual(darkRuleStyle.whiteSpace, 'pre-wrap', 'The dark rule field keeps readable wrapping');
    } finally {
        harness.cleanup();
    }
});

test('preview keeps one heading and two bottom actions', (assert) => {
    const doc = createTemplateDocument(HTML.preview);
    localizeDocument(doc);

    const main = doc.querySelector('.main');
    const header = doc.querySelector('.head');
    const back = header.querySelector('#back-to-adjust');
    const close = header.querySelector('button.main_close');
    const heading = header.querySelector('.head_title');
    const actions = doc.querySelectorAll('.foot .btn');

    assert.ok(main.classList.contains('main--blocking'), 'Preview uses blocking-only styles');
    assert.ok(main.classList.contains('main--preview'), 'Preview has its own state class');
    assert.strictEqual(doc.querySelectorAll('.head').length, 1, 'Preview has one heading area');
    assert.strictEqual(header.querySelectorAll('button').length, 2, 'The header has only Back and Close');
    assert.ok(back, 'Back is in the header');
    assert.strictEqual(back && back.tagName, 'BUTTON', 'Back is a native button');
    assert.strictEqual(back && back.getAttribute('i18n-title'), 'assistant_back', 'Back has a localized name');
    assert.ok(close, 'Close is a native button in the header');
    assert.strictEqual(close && close.getAttribute('i18n-title'), 'assistant_close', 'Close has a localized name');
    assert.strictEqual(close && close.getAttribute('title'), 'Close', 'Close has a localized title');
    assert.strictEqual(close && close.getAttribute('aria-label'), 'Close', 'Close has an accessible name');
    assert.strictEqual(doc.querySelectorAll('.head_title').length, 1, 'Preview has one heading');
    assert.strictEqual(heading.getAttribute('i18n'), 'assistant_preview', 'The heading uses the Preview locale key');
    assert.strictEqual(heading.textContent, 'Preview', 'The heading is localized');
    assert.strictEqual(header.querySelector('.head_text'), null, 'The preview explanation is removed');
    assert.strictEqual(actions.length, 2, 'Only Block and Exit preview remain in the bottom row');
    assert.strictEqual(actions[0].id, 'block-element', 'Block is the first action');
    assert.strictEqual(actions[1].id, 'end-preview', 'Exit preview is the second action');
    assert.strictEqual(doc.getElementById('select-another-element'), null, 'The old bottom action is removed');
});

test('preview uses the exact English geometry in a real frame', async (assert) => {
    const element = document.createElement('div');
    element.className = 'banner';
    document.getElementById('qunit-fixture').appendChild(element);
    const { ctrl, frame } = await showDesktopView('showBlockPreview', [
        element,
        'example.com##.banner',
        null,
        {},
    ]);

    try {
        const doc = frame.contentDocument;
        const win = frame.contentWindow;
        const main = doc.querySelector('.main');
        const header = doc.querySelector('.head');
        const footer = doc.querySelector('.foot');
        const mainStyle = win.getComputedStyle(main);
        const headerStyle = win.getComputedStyle(header);
        const footerStyle = win.getComputedStyle(footer);

        assert.strictEqual(
            doc.querySelector('.head_title').textContent,
            'Preview',
            'The English Preview fixture is active',
        );
        assert.strictEqual(main.getBoundingClientRect().height, 112, 'The English Preview card is 112 px high');
        assert.strictEqual(frame.getBoundingClientRect().height, 112, 'The real frame contains the 112 px card');
        assert.strictEqual(mainStyle.justifyContent, 'flex-start', 'Preview content starts at the top');
        assert.strictEqual(
            win.getComputedStyle(doc.querySelector('.head_title')).fontWeight,
            '600',
            'Preview title remains semibold',
        );
        assert.strictEqual(mainStyle.paddingBottom, '16px', 'Preview retains 16 px bottom padding');
        assert.strictEqual(headerStyle.paddingTop, '0px', 'Preview header has no extra top padding');
        assert.strictEqual(headerStyle.paddingRight, '32px', 'Preview header leaves room for Close');
        assert.strictEqual(headerStyle.paddingBottom, '0px', 'Preview header has no bottom padding');
        assert.strictEqual(headerStyle.paddingLeft, '32px', 'Preview header leaves room for Back');
        assertRelativeRect(assert, main, header, { y: 16, height: 24 }, 'Preview header');
        assertRelativeRect(assert, main, footer, { y: 40, height: 56 }, 'Preview footer');
        assert.strictEqual(footerStyle.paddingTop, '16px', 'Preview footer has 16 px top padding');
        assert.strictEqual(footerStyle.paddingBottom, '0px', 'Preview footer has no extra bottom padding');
        footer.querySelectorAll('.btn').forEach((action) => {
            assertRelativeRect(assert, main, action, { y: 56, height: 40 }, 'Preview action');
        });
    } finally {
        cleanupDesktopView(ctrl);
        element.remove();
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

test('preview actions stay in one equal width row', async (assert) => {
    const frame = await createDialogFrame(HTML.preview);

    try {
        const doc = frame.contentDocument;
        const actionRowRule = findStyleRule(doc, '.main--preview .foot');
        const actionRule = findStyleRule(doc, '.main--preview .foot .btn');
        const actions = doc.querySelectorAll('.foot .btn');

        assert.ok(actionRowRule, 'Preview has its own action-row rule');
        if (actionRowRule) {
            assert.strictEqual(actionRowRule.style.columnGap, '12px', 'The action-row gap is 12 px');
            assert.strictEqual(actionRowRule.style.flexWrap, 'nowrap', 'The actions stay in one row');
        }
        assert.ok(actionRule, 'Preview has its own equal-width action rule');
        if (actionRule) {
            assert.strictEqual(actionRule.style.flexGrow, '1', 'Actions grow equally');
            assert.strictEqual(actionRule.style.flexBasis, '0%', 'Actions have an equal zero basis');
        }
        assert.strictEqual(actions.length, 2, 'The preview row has two actions');
        if (actions.length === 2) {
            const firstRect = actions[0].getBoundingClientRect();
            const secondRect = actions[1].getBoundingClientRect();
            assert.strictEqual(firstRect.width, secondRect.width, 'Block and Exit preview have equal widths');
            assert.strictEqual(firstRect.top, secondRect.top, 'Block and Exit preview share one row');
        }
    } finally {
        frame.remove();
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

test('preview block and exit use assigned action classes and colors', async (assert) => {
    const frame = await createDialogFrame(HTML.preview);

    try {
        const doc = frame.contentDocument;
        const win = frame.contentWindow;
        localizeDocument(doc);
        applyColorSchemeRules(frame, 'light');
        const block = doc.getElementById('block-element');
        const exit = doc.getElementById('end-preview');
        const primaryHoverRule = findStyleRule(doc, '.main--blocking .btn-active:hover');
        const secondaryHoverRule = findStyleRule(doc, '.main--blocking .btn-default:hover');

        assert.strictEqual(block.className, 'btn btn-active', 'Block uses the primary action class');
        assert.strictEqual(exit.className, 'btn btn-default', 'Exit preview uses the secondary action class');
        assert.notOk(block.classList.contains('btn-cancel'), 'Block does not retain the cancel class');
        assert.notOk(exit.classList.contains('btn-cancel'), 'Exit preview does not retain the cancel class');
        assert.strictEqual(block.textContent, 'Block', 'Preview Block keeps its localized text');
        assert.strictEqual(exit.textContent, 'Exit preview', 'Exit preview keeps its localized text');
        assert.strictEqual(win.getComputedStyle(block).fontWeight, '400', 'Preview Block has regular weight');
        assert.strictEqual(win.getComputedStyle(exit).fontWeight, '400', 'Exit preview has regular weight');
        assertOpenEyeIcon(assert, frame, exit, COLORS.secondaryIconLight, 'Light Exit preview');
        assert.strictEqual(win.getComputedStyle(block).backgroundColor, COLORS.primary, 'Block uses the green default');
        assert.strictEqual(win.getComputedStyle(exit).backgroundColor, COLORS.white, 'Exit preview uses white');
        assert.strictEqual(
            win.getComputedStyle(exit).borderTopColor,
            COLORS.mainLight,
            'Exit preview keeps its dark border',
        );
        assert.ok(primaryHoverRule, 'The primary hover is scoped to blocking views');
        if (primaryHoverRule) {
            assert.strictEqual(
                serializeColor(frame, primaryHoverRule.style.backgroundColor),
                COLORS.primaryHover,
                'Block uses the green hover',
            );
        }
        assert.ok(secondaryHoverRule, 'The secondary hover is scoped to blocking views');
        if (secondaryHoverRule) {
            assert.strictEqual(
                serializeColor(frame, secondaryHoverRule.style.backgroundColor),
                COLORS.secondaryHoverLight,
                'Exit preview uses the light secondary hover',
            );
        }

        applyColorSchemeRules(frame, 'dark');
        assertOpenEyeIcon(assert, frame, exit, COLORS.secondaryIconDark, 'Dark Exit preview');
        assert.strictEqual(exit.textContent, 'Exit preview', 'Theme changes preserve the localized Exit preview text');
    } finally {
        frame.remove();
    }
});

test('preview removes only blocking cancel usage', async (assert) => {
    [HTML.selector_menu, HTML.slider_menu, HTML.preview].forEach((view) => {
        const doc = createTemplateDocument(view);
        assert.strictEqual(doc.querySelector('.btn-cancel'), null, 'Blocking templates do not use Cancel styles');
    });

    const frame = await createDialogFrame(HTML.preview);

    try {
        const doc = frame.contentDocument;
        const lightRule = findStyleRule(doc, '.btn-cancel', 'light');
        const lightHoverRule = findStyleRule(doc, '.btn-cancel:hover, .btn-cancel:focus-visible', 'light');
        const darkDisabledRule = findStyleRule(
            doc,
            '.btn-cancel:disabled, .btn-cancel[disabled], .btn-cancel.disabled',
            'dark',
        );

        assert.ok(lightRule, 'The global light Cancel rule remains');
        if (lightRule) {
            assert.strictEqual(
                serializeColor(frame, lightRule.style.backgroundColor),
                'rgb(246, 114, 71)',
                'The global light Cancel color is unchanged',
            );
        }
        assert.ok(lightHoverRule, 'The global light Cancel hover rule remains');
        if (lightHoverRule) {
            assert.strictEqual(
                serializeColor(frame, lightHoverRule.style.backgroundColor),
                'rgb(223, 103, 64)',
                'The global light Cancel hover color is unchanged',
            );
        }
        assert.ok(darkDisabledRule, 'The global dark Cancel disabled rule remains');
        if (darkDisabledRule) {
            assert.strictEqual(
                serializeColor(frame, darkDisabledRule.style.backgroundColor),
                'rgb(123, 57, 35)',
                'The global dark Cancel disabled color is unchanged',
            );
        }
    } finally {
        frame.remove();
    }
});
