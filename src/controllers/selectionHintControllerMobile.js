/**
 * AdGuard Assistant helps users create rules for blocking page elements.
 * Copyright (C) 2026 AdGuard Software Ltd.
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see <https://www.gnu.org/licenses/>.
 */

export const HINT_FALLBACK_DELAY_MS = 2250;

const HINT_ANIMATION_NAME = 'adg-selection-hint-fade';

/**
 * Controls the transient mobile selection hint.
 *
 * @param {Object} iframe Iframe controller.
 * @returns {{init: init, close: close}} Hint controller interface.
 * @constructor
 */
export default function SelectionHintControllerMobile(iframe) {
    const iframeCtrl = iframe;
    let hint = null;
    let frameWindow = null;
    let fallbackTimer = null;
    let finished = true;
    let onAnimationEnd = null;

    /**
     * Removes listeners, timers, and animations.
     *
     * @returns {void}
     */
    const close = () => {
        finished = true;

        if (hint) {
            hint.removeEventListener('animationend', onAnimationEnd);
        }
        if (frameWindow && fallbackTimer !== null) {
            frameWindow.clearTimeout(fallbackTimer);
        }
        fallbackTimer = null;

        if (hint && typeof hint.getAnimations === 'function') {
            hint.getAnimations().forEach((animation) => animation.cancel());
        }

        hint = null;
        frameWindow = null;
    };

    /**
     * Hides the hint once and releases its resources.
     *
     * @returns {void}
     */
    const finish = () => {
        if (finished) {
            return;
        }

        iframeCtrl.hideIframe();
        close();
    };

    /**
     * Finishes the hint after its own fade ends.
     *
     * @param {AnimationEvent} event Animation event.
     * @returns {void}
     */
    onAnimationEnd = (event) => {
        if (event.animationName === HINT_ANIMATION_NAME) {
            finish();
        }
    };

    /**
     * Initializes the hint in its iframe.
     *
     * @param {HTMLIFrameElement} frame Hint iframe.
     * @returns {void}
     */
    const init = (frame) => {
        close();
        hint = frame.contentDocument.querySelector('.adg-selection-hint');
        if (!hint) {
            return;
        }

        frameWindow = frame.contentWindow;
        finished = false;
        hint.addEventListener('animationend', onAnimationEnd);
        fallbackTimer = frameWindow.setTimeout(finish, HINT_FALLBACK_DELAY_MS);
    };

    return {
        init,
        close,
    };
}
