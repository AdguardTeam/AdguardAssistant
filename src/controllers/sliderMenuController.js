import { events, isTrustedEvent } from '../utils/common-utils';
import {
    hasClass,
    addClass,
    removeClass,
    show,
    hide,
    toArray,
    getParentsLevel,
    getAllChildren,
} from '../utils/dom-utils';
import selector from '../adguard-selector';
import sliderWidget from '../slider-widget';
import adguardRulesConstructor from '../adguard-rules-constructor';
import localization from '../localization';
import log from '../log';

const RULE_LINE_SEPARATOR_REGEX = /[\r\n\u2028\u2029]/g;
const COPY_FEEDBACK_DURATION_MS = 2000;
const COPY_ICON_HREF = '#icon-copy';
const COPY_SUCCESS_ICON_HREF = '#icon-check';
const COPY_ERROR_ICON_HREF = '#icon-cross';

/**
 * Slider menu controller
 * @param addRule
 * @returns {{init: init}}
 * @constructor
 */
export default function SliderMenuController(addRule, iframe) {
    let contentDocument = null;
    let selectedElement = null;
    let startElement = null;
    let currentElement = null;
    let copyButton = null;
    let copyFeedbackTimer = null;
    const iframeCtrl = iframe;

    const getFilterRuleInputText = () => contentDocument.getElementById('filter-rule').value;

    const clearCopyFeedbackTimer = () => {
        if (copyFeedbackTimer !== null && contentDocument && contentDocument.defaultView) {
            contentDocument.defaultView.clearTimeout(copyFeedbackTimer);
        }
        copyFeedbackTimer = null;
    };

    const close = () => {
        clearCopyFeedbackTimer();
        iframeCtrl.removeIframe();
    };

    const setAdvancedState = (expanded) => {
        const extendedSettingsText = contentDocument.querySelector('#ExtendedSettingsText');
        const advancedSettings = contentDocument.querySelector('#advanced-settings');
        const main = contentDocument.querySelector('.main--adjust');

        if (expanded) {
            addClass(advancedSettings, 'open');
            addClass(extendedSettingsText, 'active');
            addClass(main, 'main--advanced-open');
        } else {
            removeClass(advancedSettings, 'open');
            removeClass(extendedSettingsText, 'active');
            removeClass(main, 'main--advanced-open');
        }
        extendedSettingsText.setAttribute('aria-expanded', String(expanded));

        if (expanded) {
            iframeCtrl.resizeSliderMenuToAdvanced();
        } else {
            iframeCtrl.resizeSliderMenuToNormal();
        }
    };

    const expandAdvanced = () => {
        setAdvancedState(!hasClass(contentDocument.querySelector('#advanced-settings'), 'open'));
    };

    const showPreview = (e) => {
        if (!isTrustedEvent(e)) {
            return;
        }

        const options = {
            isBlockByUrl: contentDocument.getElementById('block-by-url-checkbox').checked,
            isBlockSimilar: contentDocument.getElementById('block-similar-checkbox').checked,
            isBlockOneDomain: contentDocument.getElementById('one-domain-checkbox').checked,
            // Slider widget value is inverted
            sliderValue: sliderWidget.getValue(),
            isAdvancedSettingsOpen: hasClass(contentDocument.querySelector('#advanced-settings'), 'open'),
        };

        iframeCtrl.showBlockPreview(
            selectedElement,
            getFilterRuleInputText(),
            startElement,
            options,
        );
    };

    const blockElement = (e) => {
        if (!isTrustedEvent(e)) {
            return;
        }

        const path = getFilterRuleInputText();
        iframeCtrl.blockElement(path, addRule, selectedElement);
    };

    const handleShowBlockSettings = (showBlockByUrl, showBlockSimilar) => {
        const blockByUrlBlock = contentDocument.querySelector('#block-by-url-checkbox-block');
        const blockSimilarBlock = contentDocument.querySelector('#block-similar-checkbox-block');
        if (showBlockByUrl) {
            show(blockByUrlBlock);
        } else {
            contentDocument.getElementById('block-by-url-checkbox').checked = false;
            hide(blockByUrlBlock);
        }
        if (showBlockSimilar) {
            show(blockSimilarBlock);
        } else {
            contentDocument.getElementById('block-similar-checkbox').checked = false;
            hide(blockSimilarBlock);
        }
    };

    const haveClassAttribute = (element) => {
        const { className } = element;
        return className && typeof className === 'string' && className.trim() !== '';
    };

    const setFilterRuleInputText = (ruleText) => {
        contentDocument.getElementById('filter-rule').value = ruleText;
    };

    const normalizeRuleInput = () => {
        const input = contentDocument.getElementById('filter-rule');
        const { value } = input;
        const normalizedValue = value.replace(RULE_LINE_SEPARATOR_REGEX, '');

        if (value === normalizedValue) {
            return;
        }

        const { selectionStart, selectionEnd, selectionDirection } = input;
        const countRemovedBefore = (position) => {
            const matches = value.slice(0, position).match(RULE_LINE_SEPARATOR_REGEX);
            return matches ? matches.length : 0;
        };

        input.value = normalizedValue;
        input.setSelectionRange(
            selectionStart - countRemovedBefore(selectionStart),
            selectionEnd - countRemovedBefore(selectionEnd),
            selectionDirection,
        );
    };

    const setCopyButtonState = (state) => {
        if (!copyButton || !copyButton.isConnected) {
            return;
        }

        let iconHref = COPY_ICON_HREF;
        let titleKey = 'assistant_copy_rule';
        if (state === 'copied') {
            iconHref = COPY_SUCCESS_ICON_HREF;
            titleKey = 'assistant_copied';
        } else if (state === 'failed') {
            iconHref = COPY_ERROR_ICON_HREF;
            titleKey = 'assistant_copy_failed';
        }

        const icon = copyButton.querySelector('use');
        if (icon) {
            icon.setAttribute('xlink:href', iconHref);
        }

        const title = localization.getMessage(titleKey);
        copyButton.setAttribute('title', title);
        copyButton.setAttribute('aria-label', title);

        if (state === 'copied' || state === 'failed') {
            copyButton.setAttribute('data-copy-state', state);
        } else {
            copyButton.removeAttribute('data-copy-state');
        }
    };

    const showCopyFeedback = (state) => {
        clearCopyFeedbackTimer();
        setCopyButtonState(state);
        if (!contentDocument || !contentDocument.defaultView) {
            return;
        }

        copyFeedbackTimer = contentDocument.defaultView.setTimeout(() => {
            copyFeedbackTimer = null;
            setCopyButtonState('idle');
        }, COPY_FEEDBACK_DURATION_MS);
    };

    const copyRuleWithDocument = (ruleText) => {
        const { activeElement } = contentDocument;
        const selection = activeElement && typeof activeElement.selectionStart === 'number'
            ? {
                start: activeElement.selectionStart,
                end: activeElement.selectionEnd,
                direction: activeElement.selectionDirection,
            }
            : null;
        const temporaryField = contentDocument.createElement('textarea');
        temporaryField.value = ruleText;
        temporaryField.setAttribute('readonly', '');
        temporaryField.setAttribute('aria-hidden', 'true');
        temporaryField.tabIndex = -1;
        temporaryField.style.position = 'fixed';
        temporaryField.style.top = '0';
        temporaryField.style.left = '-9999px';

        try {
            contentDocument.body.appendChild(temporaryField);
            temporaryField.focus();
            temporaryField.select();
            temporaryField.setSelectionRange(0, temporaryField.value.length);
            return contentDocument.execCommand('copy');
        } finally {
            temporaryField.remove();
            if (activeElement && activeElement.isConnected) {
                activeElement.focus();
                if (selection) {
                    activeElement.setSelectionRange(selection.start, selection.end, selection.direction);
                }
            }
        }
    };

    const copyRule = async () => {
        const ruleText = getFilterRuleInputText();
        const { clipboard } = contentDocument.defaultView.navigator;
        let clipboardError = null;

        if (clipboard && typeof clipboard.writeText === 'function') {
            try {
                await clipboard.writeText(ruleText);
                showCopyFeedback('copied');
                return;
            } catch (error) {
                clipboardError = error;
            }
        }

        let copied = false;
        try {
            copied = copyRuleWithDocument(ruleText);
        } catch (error) {
            clipboardError = error;
        }

        if (copied) {
            showCopyFeedback('copied');
            return;
        }

        log.error(`Could not copy rule: ${clipboardError || 'document copy command failed'}`);
        showCopyFeedback('failed');
    };

    const onScopeChange = () => {
        const isBlockByUrl = contentDocument.getElementById('block-by-url-checkbox').checked;
        const isBlockSimilar = contentDocument.getElementById('block-similar-checkbox').checked;
        const isBlockOneDomain = contentDocument.getElementById('one-domain-checkbox').checked;

        handleShowBlockSettings(
            adguardRulesConstructor.haveUrlBlockParameter(selectedElement) && !isBlockSimilar,
            haveClassAttribute(selectedElement) && !isBlockByUrl,
        );

        const options = {
            urlMask: adguardRulesConstructor.getUrlBlockAttribute(selectedElement),
            cssSelectorType: isBlockSimilar ? 'SIMILAR' : 'STRICT_FULL',
            isBlockOneDomain,
            url: document.location,
            ruleType: isBlockByUrl ? 'URL' : 'CSS',
        };

        const ruleText = adguardRulesConstructor.constructRuleText(selectedElement, options);
        setFilterRuleInputText(ruleText);
        iframeCtrl.resizeIframe();
    };

    const bindEvents = () => {
        const menuEvents = {
            '.main_close': close,
            '#ExtendedSettingsText': expandAdvanced,
            '#adg-back': iframeCtrl.showSelectorMenu,
            '#adg-preview': showPreview,
            '#adg-accept': blockElement,
            '#copy-rule': copyRule,
            '#block-by-url-checkbox-block': onScopeChange,
            '#one-domain-checkbox-block': onScopeChange,
            '#block-similar-checkbox-block': onScopeChange,
        };
        Object.keys(menuEvents).forEach((item) => {
            const elems = contentDocument.querySelectorAll(item);
            toArray(elems).forEach((elem) => elem.addEventListener('click', menuEvents[item]));
        });
    };

    const makeDefaultCheckboxesForDetailedMenu = (options) => {
        contentDocument.getElementById('block-by-url-checkbox').checked = options && options.isBlockByUrl;
        contentDocument.getElementById('block-similar-checkbox').checked = options && options.isBlockSimilar;
        contentDocument.getElementById('one-domain-checkbox').checked = options && options.isBlockOneDomain;

        if (options && (options.isBlockByUrl || options.isBlockSimilar)) {
            handleShowBlockSettings(options.isBlockByUrl, options.isBlockSimilar);
        }
    };

    const onSliderMove = (element) => {
        selectedElement = element;
        selector.selectElement(element);

        makeDefaultCheckboxesForDetailedMenu();
        onScopeChange();
        handleShowBlockSettings(
            adguardRulesConstructor.haveUrlBlockParameter(element),
            haveClassAttribute(element),
        );
    };

    const createSlider = (setElement, savedSliderValue) => {
        const parents = getParentsLevel(selectedElement);
        const children = getAllChildren(selectedElement);

        const value = Math.abs(parents.length + 1);
        const max = parents.length + children.length + 1;

        const min = 1;
        const options = { value, min, max };
        const slider = contentDocument.querySelector('#slider');

        if (min === max) {
            // hide slider text
            hide(slider);
        }

        options.onSliderMove = (delta) => {
            let elem;
            if (delta > 0) {
                elem = parents[delta - 1];
            }
            if (delta === 0) {
                elem = startElement;
            }
            if (delta < 0) {
                elem = children[Math.abs(delta + 1)];
            }

            onSliderMove(elem);
        };

        let currentVal = options.value;
        let isReversedValue = false;

        // set slider position after returning from preview mode
        if (savedSliderValue !== undefined && savedSliderValue !== null) {
            currentVal = savedSliderValue;
            // savedSliderValue comes from getValue() which returns the UI value (already reversed)
            isReversedValue = true;
        } else if (setElement) {
            const setElementParents = getParentsLevel(setElement);
            currentVal = setElementParents.length + 1;
        }

        // Convert to reversed slider value (slider is inverted) only if not already reversed
        const reversedValue = isReversedValue ? currentVal : options.max - currentVal + options.min;

        sliderWidget.init(slider, {
            min: options.min,
            max: options.max,
            value: reversedValue,
            minLabel: localization.getMessage('assistant_slider_min'),
            maxLabel: localization.getMessage('assistant_slider_max'),
            ariaLabelledBy: 'head_title',
            // eslint-disable-next-line no-shadow
            onValueChanged(value) {
                // max - value + min is because we have reversed slider
                const delta = options.value - (options.max - value + options.min);
                options.onSliderMove(delta);
            },
        });
    };

    /*
     Called from IframeController._showMenuItem to initialize view
     */
    // eslint-disable-next-line no-shadow
    const init = (iframe, options) => {
        selectedElement = options.element;
        startElement = selectedElement;
        // eslint-disable-next-line prefer-destructuring
        contentDocument = iframe.contentDocument;
        copyButton = contentDocument.getElementById('copy-rule');
        // eslint-disable-next-line prefer-destructuring
        currentElement = options.currentElement;
        bindEvents();
        const savedSliderValue = options.options && options.options.sliderValue;
        createSlider(currentElement, savedSliderValue);
        onScopeChange();
        selector.selectElement(selectedElement);

        // select current element after returning from preview mode
        if (currentElement) {
            onSliderMove(currentElement);
        }

        const filterRuleInput = contentDocument.getElementById('filter-rule');
        events.add(filterRuleInput, 'input', normalizeRuleInput);

        // make input clickable with right mouse button for text editing
        events.add(filterRuleInput, 'contextmenu', (e) => {
            e.stopPropagation();
        });

        if (options.path) {
            setFilterRuleInputText(options.path);
        }

        if (options.options) {
            makeDefaultCheckboxesForDetailedMenu(options.options);
        }

        setAdvancedState(Boolean(options.options && options.options.isAdvancedSettingsOpen));
    };

    return {
        init,
    };
}
