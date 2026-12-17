/* global QUnit */
import IframeController from '../src/iframe';
import IframeControllerMobile from '../src/iframe.mobile';
import selector from '../src/adguard-selector';
import protectedApi from '../src/protectedApi';
import ioc from '../src/ioc';
import settings from '../src/settings';

const { test, module } = QUnit;

const GREEN = 'rgb(103, 178, 121)';
const FILL_GREEN = 'rgba(103, 178, 121, 0.3)';
const DIM_BLACK = 'rgba(0, 0, 0, 0.2)';
const OVERLAY_Z_INDEX = '2147483645';
const FRAME_Z_INDEX = '2147483646';
const POPUP_Z_INDEX = '2147483647';

/**
 * Creates a visible page element at a known document position.
 *
 * @param {Object} [geometry] Element geometry.
 * @returns {HTMLDivElement} Page element.
 */
const createPageTarget = (geometry = {}) => {
    const target = document.createElement('div');
    target.textContent = 'Selected content remains readable';
    Object.assign(target.style, {
        position: 'absolute',
        left: '240px',
        top: '180px',
        width: '160px',
        height: '90px',
        display: 'block',
        visibility: 'visible',
        opacity: '1',
        background: 'white',
        zIndex: '1',
        ...geometry,
    });
    document.body.appendChild(target);
    return target;
};

/**
 * Returns the document-relative bounds used by the selector.
 *
 * @param {Element} element Selected element.
 * @returns {Object} Element bounds.
 */
const getTargetBounds = (element) => {
    const rootRect = document.documentElement.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    return {
        top: rect.top - rootRect.top,
        left: rect.left - rootRect.left,
        width: element.offsetWidth,
        height: element.offsetHeight,
    };
};

/**
 * Asserts absolute overlay geometry.
 *
 * @param {Object} assert QUnit assertion object.
 * @param {Element} element Overlay element.
 * @param {Object} expected Expected bounds.
 * @param {string} label Assertion label.
 */
const assertGeometry = (assert, element, expected, label) => {
    const style = window.getComputedStyle(element);
    ['top', 'left', 'width', 'height'].forEach((property) => {
        assert.strictEqual(style[property], `${expected[property]}px`, `${label} ${property}`);
    });
};

/**
 * Asserts layout geometry rather than only declared CSS values.
 *
 * @param {Object} assert QUnit assertion object.
 * @param {Element} element Overlay element.
 * @param {Object} expected Expected bounds.
 * @param {string} label Assertion label.
 */
const assertActualGeometry = (assert, element, expected, label) => {
    const rootRect = document.documentElement.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    assert.strictEqual(rect.top - rootRect.top, expected.top, `${label} actual top`);
    assert.strictEqual(rect.left - rootRect.left, expected.left, `${label} actual left`);
    assert.strictEqual(element.offsetWidth, expected.width, `${label} actual width`);
    assert.strictEqual(element.offsetHeight, expected.height, `${label} actual height`);
};

/**
 * Asserts the separate element-tag label below the plain frame sides.
 *
 * @param {Object} assert QUnit assertion object.
 * @param {Element} bottom Bottom label element.
 * @param {Element} left Left frame element.
 * @param {Element} target Selected element.
 * @param {number} borderWidth Plain frame thickness.
 * @param {string} label Assertion label.
 */
const assertBottomLabel = (assert, bottom, left, target, borderWidth, label) => {
    const bounds = getTargetBounds(target);
    const style = window.getComputedStyle(bottom);
    assert.strictEqual(bottom.textContent, 'body div', `${label} retains the element-tag text`);
    assert.strictEqual(style.display, 'block', `${label} remains displayed`);
    assert.strictEqual(style.visibility, 'visible', `${label} remains visible`);
    assert.strictEqual(style.textAlign, 'left', `${label} text stays left aligned`);
    assert.strictEqual(bottom.offsetLeft, left.offsetLeft, `${label} aligns with the left frame`);
    assert.strictEqual(style.height, '12px', `${label} retains its content height`);
    assert.strictEqual(style.paddingTop, '2px', `${label} retains its top padding`);
    assert.strictEqual(style.paddingBottom, '2px', `${label} retains its bottom padding`);
    assert.strictEqual(style.paddingLeft, '5px', `${label} retains its text inset`);
    assert.strictEqual(style.paddingRight, '0px', `${label} has no right padding`);
    assert.strictEqual(bottom.offsetHeight, 16, `${label} actual height includes its vertical padding`);
    assert.strictEqual(
        bottom.offsetWidth,
        bounds.width + 4 + borderWidth + 5,
        `${label} actual width includes its text inset`,
    );
    assert.ok(bottom.scrollHeight <= bottom.offsetHeight, `${label} text is not clipped vertically`);
};

/**
 * Returns the four frame elements associated with a target.
 *
 * @param {Element} target Selected element.
 * @returns {Element[]} Frame elements in top, bottom, left, right order.
 */
const getFrames = (target) => Array.from(document.documentElement.children)
    .filter((element) => element.target_elem === target);

/**
 * Removes the global picker stylesheet.
 */
const removePickerStyles = () => {
    const styles = document.getElementById('adg-styles-selector');
    if (styles) {
        styles.remove();
    }
};

/**
 * Shows the real desktop Choose state and retains its closed root.
 *
 * @returns {Promise<Object>} Desktop controller, frame, and closed root.
 */
const showDesktopSelector = async () => {
    let closedRoot = null;
    const originalAttachClosedShadowRoot = protectedApi.attachClosedShadowRoot;
    protectedApi.attachClosedShadowRoot = (element) => {
        closedRoot = originalAttachClosedShadowRoot(element);
        return closedRoot;
    };

    const ctrl = IframeController();
    ioc.register('iframeController', ctrl);
    const shown = new Promise((resolve) => {
        ctrl.onShowMenuItem.attach(resolve);
    });

    try {
        ctrl.showSelectorMenu();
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
 * Cleans up a real iframe controller and global selection nodes.
 *
 * @param {Object} ctrl Iframe controller.
 */
const cleanupController = (ctrl) => {
    if (ctrl) {
        ctrl.removeIframe();
    }
    selector.close();
    removePickerStyles();
};

module('selection rendering');

test('desktop selection adds translucent fill and four surrounding dim layers', async (assert) => {
    const target = createPageTarget();
    const originalGetStyleNonce = settings.getStyleNonce;
    const previousNonce = settings.getStyleNonce();
    const expectedNonce = 'selection-test-nonce';
    settings.getStyleNonce = () => expectedNonce;
    let ctrl = null;

    try {
        const desktop = await showDesktopSelector();
        ctrl = desktop.ctrl;
        selector.selectElement(target);

        const fill = document.querySelector('.adguard-selection-fill');
        const dims = Array.from(document.querySelectorAll('.adguard-page-dim'));
        const bounds = getTargetBounds(target);
        const documentWidth = document.documentElement.scrollWidth;
        const documentHeight = document.documentElement.scrollHeight;

        assert.ok(fill, 'Desktop selection has one fill');
        assert.strictEqual(dims.length, 4, 'Desktop selection has four dim regions');
        assert.strictEqual(desktop.closedRoot.mode, 'closed', 'The dialog root remains closed');
        assert.strictEqual(desktop.closedRoot.host.shadowRoot, null, 'The page cannot open the dialog root');
        assert.strictEqual(
            document.getElementById('adg-styles-selector').getAttribute('nonce'),
            expectedNonce,
            'The existing picker stylesheet retains the configured nonce',
        );

        if (fill) {
            assertGeometry(assert, fill, bounds, 'Selection fill');
            assert.strictEqual(
                window.getComputedStyle(fill).backgroundColor,
                FILL_GREEN,
                'The fill is thirty percent green',
            );
        }

        if (dims.length === 4) {
            const expectedDims = [
                {
                    top: 0,
                    left: 0,
                    width: documentWidth,
                    height: bounds.top,
                },
                {
                    top: bounds.top,
                    left: bounds.left + bounds.width,
                    width: documentWidth - bounds.left - bounds.width,
                    height: bounds.height,
                },
                {
                    top: bounds.top + bounds.height,
                    left: 0,
                    width: documentWidth,
                    height: documentHeight - bounds.top - bounds.height,
                },
                {
                    top: bounds.top,
                    left: 0,
                    width: bounds.left,
                    height: bounds.height,
                },
            ];

            dims.forEach((dim, index) => {
                assertGeometry(assert, dim, expectedDims[index], `Dim region ${index + 1}`);
                assert.strictEqual(
                    window.getComputedStyle(dim).backgroundColor,
                    DIM_BLACK,
                    `Dim region ${index + 1} is twenty percent black`,
                );
            });

            const targetRect = target.getBoundingClientRect();
            dims.forEach((dim, index) => {
                const rect = dim.getBoundingClientRect();
                const crossesTarget = rect.left < targetRect.right
                    && rect.right > targetRect.left
                    && rect.top < targetRect.bottom
                    && rect.bottom > targetRect.top;
                assert.notOk(crossesTarget, `Dim region ${index + 1} does not cover the selection`);
            });
        }
    } finally {
        cleanupController(ctrl);
        settings.getStyleNonce = originalGetStyleNonce;
        target.remove();
    }
    assert.strictEqual(settings.getStyleNonce(), previousNonce, 'The prior nonce setting is restored');
});

test('selection overlays do not intercept content or popup controls', async (assert) => {
    const target = createPageTarget();
    const underlyingButton = document.createElement('button');
    underlyingButton.type = 'button';
    underlyingButton.textContent = 'Page control';
    Object.assign(underlyingButton.style, {
        position: 'fixed',
        left: '620px',
        top: '450px',
        width: '120px',
        height: '40px',
        zIndex: '10',
    });
    document.body.appendChild(underlyingButton);
    let ctrl = null;

    try {
        const { frame } = await showDesktopSelector();
        ctrl = ioc.get('iframeController');
        selector.selectElement(target);

        const overlays = Array.from(document.querySelectorAll('.adguard-selection-fill, .adguard-page-dim'));
        const frames = getFrames(target);
        const targetStyle = window.getComputedStyle(target);
        const pickerSheet = document.getElementById('adg-styles-selector').sheet;
        const popupRule = Array.from(pickerSheet.cssRules)
            .find((rule) => rule.selectorText === 'iframe#adguard-assistant-dialog');

        assert.strictEqual(overlays.length, 5, 'The fill and four dim regions are present');
        overlays.forEach((overlay) => {
            const style = window.getComputedStyle(overlay);
            assert.strictEqual(style.pointerEvents, 'none', 'Selection overlays pass pointer events through');
            assert.strictEqual(style.zIndex, OVERLAY_Z_INDEX, 'Selection overlays use the lower stacking level');
        });
        assert.strictEqual(frames.length, 4, 'The green frame is present');
        frames.forEach((frameElement) => {
            assert.strictEqual(
                window.getComputedStyle(frameElement).zIndex,
                FRAME_Z_INDEX,
                'The green frame is above the fill and dim regions',
            );
        });
        assert.ok(popupRule, 'The popup has an explicit stacking rule');
        if (popupRule) {
            assert.strictEqual(popupRule.style.zIndex, POPUP_Z_INDEX, 'The popup is above every selection layer');
        }

        assert.strictEqual(targetStyle.display, 'block', 'Selected content stays displayed');
        assert.strictEqual(targetStyle.visibility, 'visible', 'Selected content stays visible');
        assert.strictEqual(targetStyle.opacity, '1', 'Selected content is not faded');
        assert.strictEqual(target.textContent, 'Selected content remains readable', 'Selected text is preserved');

        const underlyingRect = underlyingButton.getBoundingClientRect();
        const underlyingHit = document.elementFromPoint(
            underlyingRect.left + underlyingRect.width / 2,
            underlyingRect.top + underlyingRect.height / 2,
        );
        assert.strictEqual(underlyingHit, underlyingButton, 'Dimming does not intercept page controls');

        const close = frame.contentDocument.querySelector('.main_close');
        const closeRect = close.getBoundingClientRect();
        const popupHit = frame.contentDocument.elementFromPoint(
            closeRect.left + closeRect.width / 2,
            closeRect.top + closeRect.height / 2,
        );
        assert.ok(popupHit && close.contains(popupHit), 'The popup Close control remains hit-testable');
    } finally {
        cleanupController(ctrl);
        target.remove();
        underlyingButton.remove();
    }
});

test('mobile selection uses a three pixel green frame without dimming', async (assert) => {
    const target = createPageTarget();
    let ctrl = null;

    try {
        ctrl = IframeControllerMobile();
        ioc.register('iframeController', ctrl);
        const shown = new Promise((resolve) => {
            ctrl.onShowMenuItem.attach(resolve);
        });
        ctrl.showSelectorMenu();
        await shown;
        ctrl.startSelect();
        selector.selectElement(target);

        const frames = getFrames(target);
        const fill = document.querySelector('.adguard-selection-fill');
        const dims = document.querySelectorAll('.adguard-page-dim');

        assert.strictEqual(frames.length, 4, 'Mobile selection has four frame sides');
        if (frames.length === 4) {
            const [top, bottom, left, right] = frames;
            const bounds = getTargetBounds(target);
            assert.strictEqual(top.offsetHeight, 3, 'The top frame is actually 3 px thick');
            assert.strictEqual(top.offsetWidth, bounds.width + 10, 'The top frame spans both plain sides');
            assert.strictEqual(left.offsetWidth, 3, 'The left frame is actually 3 px thick');
            assert.strictEqual(right.offsetWidth, 3, 'The right frame is actually 3 px thick');
            assert.strictEqual(left.offsetHeight, bounds.height + 4, 'The left frame keeps its padding geometry');
            assert.strictEqual(right.offsetHeight, bounds.height + 4, 'The right frame keeps its padding geometry');
            assertBottomLabel(assert, bottom, left, target, 3, 'The mobile bottom tag label');
            frames.forEach((frameElement) => {
                assert.strictEqual(
                    window.getComputedStyle(frameElement).backgroundColor,
                    GREEN,
                    'Every mobile frame side is green',
                );
            });
        }
        assert.ok(fill, 'Mobile selection has a fill');
        if (fill) {
            assertGeometry(assert, fill, getTargetBounds(target), 'Mobile selection fill');
            assert.strictEqual(
                window.getComputedStyle(fill).backgroundColor,
                FILL_GREEN,
                'The mobile fill is thirty percent green',
            );
        }
        assert.strictEqual(dims.length, 0, 'Mobile selection has no page dimming');
    } finally {
        cleanupController(ctrl);
        target.remove();
    }
});

test('hostile page CSS cannot hide selection overlays', (assert) => {
    const firstTarget = createPageTarget();
    const target = createPageTarget({
        left: '360px',
        top: '300px',
        width: '140px',
        height: '80px',
    });
    const hostileStyles = document.createElement('style');

    try {
        selector.init(() => {}, undefined, { dimPage: true });
        selector.selectElement(firstTarget);

        hostileStyles.textContent = 'html > div {'
            + ' display: none !important; visibility: hidden !important;'
            + ' content-visibility: hidden !important; opacity: 0 !important;'
            + ' position: fixed !important; top: 0 !important; left: 0 !important;'
            + ' width: 1px !important; height: 1px !important;'
            + ' min-width: 200px !important; max-width: 0 !important;'
            + ' min-height: 200px !important; max-height: 0 !important;'
            + ' background: white !important; pointer-events: auto !important;'
            + ' z-index: 0 !important; margin: 10px !important; padding: 10px !important;'
            + ' border: 10px solid red !important; box-sizing: border-box !important;'
            + ' transform: translate(20px, 20px) !important; translate: 10px 20px !important;'
            + ' scale: 2 !important; rotate: 45deg !important; filter: blur(2px) !important;'
            + ' backdrop-filter: blur(2px) !important; clip-path: inset(50%) !important;'
            + ' contain: strict !important; }';
        document.head.appendChild(hostileStyles);

        selector.selectElement(target);

        const fill = document.querySelector('.adguard-selection-fill');
        const dims = Array.from(document.querySelectorAll('.adguard-page-dim'));
        const frames = getFrames(target);
        const bounds = getTargetBounds(target);
        const documentWidth = document.documentElement.scrollWidth;
        const documentHeight = document.documentElement.scrollHeight;
        const expectedDims = [
            {
                top: 0,
                left: 0,
                width: documentWidth,
                height: bounds.top,
            },
            {
                top: bounds.top,
                left: bounds.left + bounds.width,
                width: documentWidth - bounds.left - bounds.width,
                height: bounds.height,
            },
            {
                top: bounds.top + bounds.height,
                left: 0,
                width: documentWidth,
                height: documentHeight - bounds.top - bounds.height,
            },
            {
                top: bounds.top,
                left: 0,
                width: bounds.left,
                height: bounds.height,
            },
        ];

        assert.ok(fill, 'The fill survives hostile page CSS');
        assert.strictEqual(dims.length, 4, 'All four dim regions survive hostile page CSS');
        if (fill) {
            assertGeometry(assert, fill, bounds, 'Protected selection fill');
            assertActualGeometry(assert, fill, bounds, 'Protected selection fill');
            ['min-width', 'max-width', 'min-height', 'max-height'].forEach((property) => {
                assert.strictEqual(
                    fill.style.getPropertyPriority(property),
                    'important',
                    `The fill protects ${property} with an important inline declaration`,
                );
            });
            const style = window.getComputedStyle(fill);
            assert.strictEqual(style.display, 'block', 'The fill remains displayed');
            assert.strictEqual(style.visibility, 'visible', 'The fill remains visible');
            assert.strictEqual(style.contentVisibility, 'visible', 'The fill content is not skipped');
            assert.strictEqual(style.opacity, '1', 'The fill remains opaque enough to show its translucent color');
            assert.strictEqual(style.backgroundColor, FILL_GREEN, 'The fill color cannot be replaced');
            assert.strictEqual(style.pointerEvents, 'none', 'The fill keeps pointer pass-through');
            assert.strictEqual(style.position, 'absolute', 'The fill keeps absolute positioning');
            assert.strictEqual(style.transform, 'none', 'The fill cannot be transformed');
        }
        dims.forEach((dim, index) => {
            assertGeometry(assert, dim, expectedDims[index], `Protected dim region ${index + 1}`);
            assertActualGeometry(assert, dim, expectedDims[index], `Protected dim region ${index + 1}`);
            ['min-width', 'max-width', 'min-height', 'max-height'].forEach((property) => {
                assert.strictEqual(
                    dim.style.getPropertyPriority(property),
                    'important',
                    `Dim region ${index + 1} protects ${property} with an important inline declaration`,
                );
            });
            const style = window.getComputedStyle(dim);
            assert.strictEqual(style.display, 'block', 'A dim region remains displayed');
            assert.strictEqual(style.visibility, 'visible', 'A dim region remains visible');
            assert.strictEqual(style.contentVisibility, 'visible', 'A dim region is not skipped');
            assert.strictEqual(style.opacity, '1', 'A dim region remains visible at its own alpha');
            assert.strictEqual(style.backgroundColor, DIM_BLACK, 'A dim color cannot be replaced');
            assert.strictEqual(style.pointerEvents, 'none', 'A dim region keeps pointer pass-through');
            assert.strictEqual(style.transform, 'none', 'A dim region cannot be transformed');
        });

        assert.strictEqual(frames.length, 4, 'All four frame sides survive hostile page CSS');
        if (frames.length === 4) {
            const [top, bottom, left, right] = frames;
            const borderWidth = 5;
            const borderPadding = 2;
            const expectedFrames = [
                {
                    top: bounds.top - borderWidth - borderPadding,
                    left: bounds.left - borderPadding - borderWidth,
                    width: bounds.width + borderPadding * 2 + borderWidth * 2,
                    height: borderWidth,
                },
                {
                    top: bounds.top + bounds.height + borderPadding,
                    left: bounds.left - borderPadding - borderWidth,
                    width: bounds.width + borderPadding * 2 + borderWidth,
                    height: 12,
                },
                {
                    top: bounds.top - borderPadding,
                    left: bounds.left - borderPadding - borderWidth,
                    width: borderWidth,
                    height: bounds.height + borderPadding * 2,
                },
                {
                    top: bounds.top - borderPadding,
                    left: bounds.left + bounds.width + borderPadding,
                    width: borderWidth,
                    height: bounds.height + borderPadding * 2,
                },
            ];

            frames.forEach((frameElement, index) => {
                const style = window.getComputedStyle(frameElement);
                assertGeometry(assert, frameElement, expectedFrames[index], `Protected frame ${index + 1}`);
                assert.strictEqual(style.display, 'block', `Frame ${index + 1} remains displayed`);
                assert.strictEqual(style.visibility, 'visible', `Frame ${index + 1} remains visible`);
                assert.strictEqual(style.backgroundColor, GREEN, `Frame ${index + 1} stays green`);
                assert.strictEqual(style.transform, 'none', `Frame ${index + 1} cannot be transformed`);
            });
            assert.strictEqual(top.offsetHeight, 5, 'The desktop top frame is actually 5 px thick');
            assert.strictEqual(top.offsetWidth, expectedFrames[0].width, 'The desktop top spans both plain sides');
            assert.strictEqual(left.offsetWidth, 5, 'The desktop left frame is actually 5 px thick');
            assert.strictEqual(right.offsetWidth, 5, 'The desktop right frame is actually 5 px thick');
            assert.strictEqual(left.offsetHeight, expectedFrames[2].height, 'The desktop left height is restored');
            assert.strictEqual(right.offsetHeight, expectedFrames[3].height, 'The desktop right height is restored');
            assertBottomLabel(assert, bottom, left, target, 5, 'The desktop bottom tag label');
        }
    } finally {
        hostileStyles.remove();
        selector.close();
        firstTarget.remove();
        target.remove();
    }
});

test('printing hides all selection layers and afterprint restores the current selection', (assert) => {
    const target = createPageTarget();

    try {
        selector.init(() => {}, undefined, { dimPage: true });
        selector.selectElement(target);

        const overlays = Array.from(document.querySelectorAll('.adguard-selection-fill, .adguard-page-dim'));
        const frames = getFrames(target);
        const selectionLayers = [...frames, ...overlays];
        assert.strictEqual(overlays.length, 5, 'The current selection has five new overlays');
        assert.strictEqual(frames.length, 4, 'The current selection has four frame sides');

        window.dispatchEvent(new Event('beforeprint'));
        selectionLayers.forEach((layer) => {
            assert.strictEqual(
                window.getComputedStyle(layer).display,
                'none',
                'Printing hides every selection layer despite its important inline display style',
            );
        });

        window.dispatchEvent(new Event('afterprint'));
        selectionLayers.forEach((layer) => {
            assert.strictEqual(
                window.getComputedStyle(layer).display,
                'block',
                'Afterprint restores the current selection layer',
            );
        });
        const restoredOverlays = Array.from(document.querySelectorAll('.adguard-selection-fill, .adguard-page-dim'));
        assert.strictEqual(restoredOverlays.length, overlays.length, 'Print restoration creates no duplicate overlays');
        restoredOverlays.forEach((overlay, index) => {
            assert.strictEqual(overlay, overlays[index], 'Print restoration reuses the existing overlay');
        });

        selector.close();
        const detachedDisplays = selectionLayers.map((layer) => layer.style.display);
        window.dispatchEvent(new Event('beforeprint'));
        window.dispatchEvent(new Event('afterprint'));
        selectionLayers.forEach((layer, index) => {
            assert.strictEqual(
                layer.style.display,
                detachedDisplays[index],
                'Selector close removes the print listeners',
            );
        });
    } finally {
        selector.close();
        target.remove();
    }
});

test('selection cleanup removes fill borders and dim layers', (assert) => {
    const target = createPageTarget();

    try {
        selector.init(() => {}, undefined, { dimPage: true });
        selector.selectElement(target);

        const fill = document.querySelector('.adguard-selection-fill');
        const dims = Array.from(document.querySelectorAll('.adguard-page-dim'));
        const frames = getFrames(target);
        assert.ok(fill, 'The fill exists before reset');
        assert.strictEqual(dims.length, 4, 'The dim regions exist before reset');
        assert.strictEqual(frames.length, 4, 'The frame exists before reset');

        selector.reset();

        [fill, ...dims, ...frames].filter(Boolean).forEach((overlay) => {
            assert.strictEqual(
                window.getComputedStyle(overlay).display,
                'none',
                'Reset hides every selection layer',
            );
        });
        assert.ok(document.contains(fill), 'Reset keeps the fill available for another selection');
        assert.strictEqual(document.querySelectorAll('.adguard-page-dim').length, 4, 'Reset only hides dim regions');

        selector.close();

        assert.strictEqual(document.querySelectorAll('.adguard-selection-fill').length, 0, 'Close removes the fill');
        assert.strictEqual(document.querySelectorAll('.adguard-page-dim').length, 0, 'Close removes every dim region');
        assert.strictEqual(getFrames(target).length, 0, 'Close removes every frame side');
        assert.ok(document.contains(target), 'Cleanup preserves the selected page content');
    } finally {
        selector.close();
        target.remove();
    }
});
