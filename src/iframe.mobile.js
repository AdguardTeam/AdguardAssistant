import { CSS, HTML } from './inline-resources';
import ioc from './ioc';
import SelectorMenuController from './controllers/selectorMenuController';
import SliderMenuControllerMobile from './controllers/sliderMenuControllerMobile';
import SelectionHintControllerMobile from './controllers/selectionHintControllerMobile';
import CustomEvent from './event';
import protectedApi from './protectedApi';
import log from './log';
import selector from './adguard-selector';
import { localizeDocument } from './localization';
import { setupDialogAccessibility } from './utils/ui-utils';
import settings from './settings';

/**
 * Manages iframe and it's content
 * @returns {{
 * showSelectorMenu: showSelectorMenu,
 * showSliderMenu: showSliderMenu,
 * setButtonPosition: setButtonPosition,
 * onCloseMenu: CustomEvent,
 * onShowMenuItem: CustomEvent,
 * removeIframe: removeIframe,
 * hideIframe: hideIframe
 * }}
 * @constructor
 */
export default function IframeControllerMobile() {
    let iframe = null;
    let iframeAnchor = null;
    let currentItem = null;
    let selectionHintController = null;

    const onCloseMenu = new CustomEvent();
    const onShowMenuItem = new CustomEvent();

    const views = {};

    views['mobilePopup.html'] = HTML.popup;
    views['mobileHint.html'] = HTML.mobile_hint;
    views['mobileMenu.html'] = HTML.mobile_menu;

    /**
     * Marks the element that hosts the assistant dialog. The element can be a
     * shadow host, so page scripts cannot find the dialog by the iframe id.
     */
    const HOST_ATTRIBUTE = 'data-adguard-assistant-dialog';
    const COMPACT_POPUP_SHADOW = '0 0 14.4px 0 rgba(0, 0, 0, 0.2)';

    const defaultCSS = {
        clip: 'auto',
        'z-index': 2147483647,
    };

    const defaultAttributes = {
        class: selector.ignoreClassName(),
        frameBorder: 0,
        allowTransparency: 'true',
        id: 'iframe-x2eRYVVQRsG9',
    };

    const updateIframeAttrs = (attrs) => {
        iframe.removeAttribute('style');
        iframe.removeAttribute('height');

        const attributes = { ...defaultAttributes, ...attrs };

        Object.keys(attributes).forEach((item) => {
            iframe.setAttribute(item, attributes[item]);
        });
    };

    /**
     * Measures main content without its fill-parent constraints.
     *
     * @param {HTMLIFrameElement} frame Dialog iframe.
     * @returns {number} Intrinsic content height in pixels.
     */
    const measureIntrinsicMainHeight = (frame) => {
        const main = frame.contentDocument.querySelector('.main');
        if (!main) {
            return 0;
        }

        const minHeight = main.style.getPropertyValue('min-height');
        const minHeightPriority = main.style.getPropertyPriority('min-height');
        const justifyContent = main.style.getPropertyValue('justify-content');
        const justifyContentPriority = main.style.getPropertyPriority('justify-content');

        try {
            main.style.setProperty('min-height', '0', 'important');
            main.style.setProperty('justify-content', 'flex-start', 'important');
            const bounds = main.getBoundingClientRect();
            return Math.max(main.scrollHeight || main.offsetHeight, Math.ceil(bounds.height));
        } finally {
            if (minHeight) {
                main.style.setProperty('min-height', minHeight, minHeightPriority);
            } else {
                main.style.removeProperty('min-height');
            }
            if (justifyContent) {
                main.style.setProperty('justify-content', justifyContent, justifyContentPriority);
            } else {
                main.style.removeProperty('justify-content');
            }
        }
    };

    const updateIframeStyles = (styles) => {
        const css = { ...defaultCSS, ...styles };

        Object.keys(css).forEach((item) => {
            if (item !== 'height') {
                iframe.style[item] = css[item];
            }
        });
        if (css.height === 'auto') {
            css.height = `${measureIntrinsicMainHeight(iframe)}px`;
        }
        if (css.height) {
            iframe.style.height = css.height;
        }
    };

    const createIframe = (onIframeLoadCallback, styles, attrs) => {
        log.debug('Creating iframe');

        if (iframe
            || document.querySelector(`#${defaultAttributes.id}`)
            || document.querySelector(`[${HOST_ATTRIBUTE}]`)) {
            log.error('Iframe already added');
            return;
        }

        iframe = protectedApi.createElement('iframe');
        iframe.addEventListener('load', () => {
            onIframeLoadCallback();
            updateIframeAttrs(attrs);
            updateIframeStyles(styles);
        });

        // The dialog is kept in a closed shadow root when Shadow DOM is
        // available, so page scripts cannot read or change the rule before
        // the user saves it.
        if (protectedApi.checkShadowDomSupport()) {
            const shadowHost = protectedApi.createElementInPageDocument('div');
            const shadowRoot = protectedApi.attachClosedShadowRoot(shadowHost);
            if (shadowRoot) {
                // Without the host reset the page CSS can hide the dialog,
                // for example `div:empty { display: none }`.
                shadowRoot.appendChild(
                    protectedApi.createStylesElement(CSS.host, settings.getStyleNonce()),
                );
                shadowRoot.appendChild(iframe);
                iframeAnchor = shadowHost;
            }
        }

        if (!iframeAnchor) {
            iframeAnchor = iframe;
        }
        iframeAnchor.setAttribute(HOST_ATTRIBUTE, '');

        const adgStylesSelector = protectedApi.createStylesElement(
            CSS.selector,
            settings.getStyleNonce(),
            'adg-styles-selector',
        );
        if (adgStylesSelector) {
            document.documentElement.appendChild(adgStylesSelector);
        }

        document.documentElement.appendChild(iframeAnchor);
    };

    const appendContent = (view) => {
        const { body } = iframe.contentDocument;
        for (let i = 0; i < body.children.length; i += 1) {
            body.removeChild(body.children[i]);
        }
        body.appendChild(view);
    };

    const hideIframe = () => {
        if (iframe) {
            iframe.style.display = 'none';
        }
    };

    const showIframe = () => {
        if (iframe) {
            iframe.style.display = 'block';
        }
    };

    const closeSelectionHint = () => {
        if (selectionHintController) {
            selectionHintController.close();
        }
    };

    const getSelectionHintController = () => {
        // The public iframe controller is registered after this constructor returns.
        if (!selectionHintController) {
            selectionHintController = new SelectionHintControllerMobile(ioc.get('iframeController'));
        }
        return selectionHintController;
    };

    const showMenuItem = (viewName, controller, options, styles, attrs) => {
        closeSelectionHint();
        if (currentItem === viewName) {
            return;
        }

        const onIframeLoad = () => {
            const frameElement = iframe;
            const view = protectedApi.createElement(views[viewName]);
            const iframeStyles = CSS.common + CSS.mobile;
            appendContent(view);
            localizeDocument(iframe.contentDocument);
            view.appendChild(
                protectedApi.createStylesElement(iframeStyles, settings.getStyleNonce()),
            );
            const isCompactView = view.matches('.main-popup, .adg-selection-hint, .main-menu');
            iframe.contentDocument.body.style.padding = isCompactView ? '0' : '';

            if (!options) {
                // eslint-disable-next-line no-param-reassign
                options = {};
            }

            if (controller) {
                controller.init(frameElement, options);
            }
            updateIframeAttrs(attrs);
            updateIframeStyles(styles);

            currentItem = viewName;
            onShowMenuItem.notify();
            showIframe();
            setupDialogAccessibility(iframe.contentDocument);
        };

        if (!iframe) {
            const adgStylesSelector = protectedApi.createStylesElement(
                CSS.selector,
                settings.getStyleNonce(),
                'adg-styles-selector',
            );
            if (adgStylesSelector) {
                document.documentElement.appendChild(adgStylesSelector);
            }

            createIframe(onIframeLoad, styles, attrs);
            return;
        }

        onIframeLoad();
    };

    const createSelectorController = () => new SelectorMenuController(
        ioc.get('iframeController'),
        { borderWidth: 3 },
    );

    const startSelect = () => {
        hideIframe();
        createSelectorController().startSelector();
        const hintStyles = {
            position: 'fixed',
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
            margin: 'auto',
            'border-radius': '8px',
            'box-shadow': COMPACT_POPUP_SHADOW,
            background: 'transparent',
            width: '288px',
            height: 'auto',
            'pointer-events': 'none',
        };
        showMenuItem('mobileHint.html', getSelectionHintController(), null, hintStyles);
    };

    const showSelectorMenu = () => {
        // The slider menu registers this handler for orientation changes, so
        // remove it when returning to Start to avoid hiding the popup later.
        window.removeEventListener('orientationchange', showSelectorMenu);
        hideIframe();
        selector.close();
        const styles = {
            position: 'fixed',
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
            margin: 'auto',
            'border-radius': '8px',
            'box-shadow': COMPACT_POPUP_SHADOW,
            background: 'transparent',
            width: '288px',
            height: 'auto',
        };

        // eslint-disable-next-line no-use-before-define
        showMenuItem('mobilePopup.html', mobilePopupButtonsInit(), null, styles);
    };

    // e.isTrusted checking for prevent programmatically events
    // see: https://github.com/AdguardTeam/AdguardAssistant/issues/134
    const removeIframe = (e) => {
        if (e && e.isTrusted === false) {
            return false;
        }

        if (!iframeAnchor) {
            return false;
        }

        closeSelectionHint();
        document.removeEventListener('click', removeIframe);
        window.removeEventListener('orientationchange', showSelectorMenu);
        document.documentElement.removeChild(iframeAnchor);
        iframe = null;
        iframeAnchor = null;
        currentItem = null;
        selector.close();
        onCloseMenu.notify();
        return undefined;
    };

    const mobilePopupButtonsInit = () => ({
        init() {
            const startSelectMode = iframe.contentDocument.querySelector('.start-select-mode');
            const closeButton = iframe.contentDocument.querySelector('.adg-close');

            startSelectMode.addEventListener('click', startSelect);
            closeButton.addEventListener('click', removeIframe);
        },
    });

    const showSliderMenu = (element) => {
        const controller = new SliderMenuControllerMobile(
            ioc.get('addRule'),
            ioc.get('iframeController'),
        );
        const options = {
            element,
        };
        const styles = {
            position: 'fixed',
            bottom: 0,
            left: '50%',
            transform: 'translateX(-50%)',
            'border-radius': '8px',
            'box-shadow': COMPACT_POPUP_SHADOW,
            background: 'transparent',
            width: '288px',
            height: 'auto',
        };

        showMenuItem('mobileMenu.html', controller, options, styles);
    };

    return {
        showSelectorMenu,
        showSliderMenu,
        onCloseMenu,
        onShowMenuItem,
        removeIframe,
        hideIframe,
        startSelect,
    };
}
