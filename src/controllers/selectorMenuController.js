import { toArray } from '../utils/dom-utils';
import selector from '../adguard-selector';

/**
 * Selector menu controller
 * @param {Object} iframe Iframe controller.
 * @param {Object} [selectionOptions] Selection rendering options.
 * @param {number} [selectionOptions.borderWidth] Plain frame width in pixels.
 * @param {boolean} [selectionOptions.dimPage] Whether to dim the page around the selection.
 * @returns {{init: init, startSelector: startSelector}}
 * @constructor
 */
export default function SelectorMenuController(iframe, selectionOptions = {}) {
    let contentDocument = null;
    const iframeCtrl = iframe;

    const close = () => {
        iframeCtrl.removeIframe();
    };

    const bindEvents = () => {
        const menuEvents = {
            '.main_close': close,
            '#cancel-select-mode': close,
        };
        Object.keys(menuEvents).forEach((item) => {
            const elems = contentDocument.querySelectorAll(item);
            toArray(elems).forEach((elem) => elem.addEventListener('click', menuEvents[item]));
        });
    };

    const onElementSelected = (element) => {
        iframeCtrl.showSliderMenu(element);
    };

    /**
     * Restarts element selection with the configured rendering options.
     *
     * @returns {void}
     */
    const startSelector = () => {
        selector.close();
        selector.init(onElementSelected, undefined, selectionOptions);
    };

    /*
     Called from IframeController._showMenuItem to initialize view
     */
    // eslint-disable-next-line no-shadow
    const init = (iframe) => {
        // eslint-disable-next-line prefer-destructuring
        contentDocument = iframe.contentDocument;
        bindEvents();
        startSelector();
    };

    return {
        init,
        startSelector,
    };
}
