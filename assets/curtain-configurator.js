/** Pricing rules, kept free of the DOM so they can be unit tested (tests/pricing.test.mjs). */
class CurtainPricing {
  /**
   * @param {{ value: string, badInput?: boolean, min: number, max: number }} input
   * @returns {{ width: number | null, error: 'widthRequired' | 'widthWhole' | 'widthRange' | null }}
   */
  static parseWidth({ value, badInput = false, min, max }) {
    const text = value.trim();
    if (badInput) return { width: null, error: 'widthWhole' };
    if (text === '') return { width: null, error: 'widthRequired' };

    const width = Number(text);
    if (!Number.isInteger(width)) return { width: null, error: 'widthWhole' };
    if (width < min || width > max) return { width: null, error: 'widthRange' };
    return { width, error: null };
  }

  static findTier(tiers, width) {
    return tiers.find(({ min, max }) => width >= min && width <= max) ?? null;
  }

  /** Final price = base price + (drop tier index x drop surcharge), in cents. */
  static calculate(tier, dropIndex) {
    return tier.basePrice + dropIndex * tier.dropSurcharge;
  }

  static findVariant(variants, { widthRange, drop, fabric }) {
    return (
      variants.find(
        (variant) => variant.widthRange === widthRange && variant.drop === drop && variant.fabric === fabric
      ) ?? null
    );
  }

  /** Formats cents with the shop's own money format, for example "${{amount}}". */
  static formatMoney(cents, format) {
    const separators = {
      amount: [2, ',', '.'],
      amount_no_decimals: [0, ',', '.'],
      amount_with_comma_separator: [2, '.', ','],
      amount_no_decimals_with_comma_separator: [0, '.', ','],
      amount_with_apostrophe_separator: [2, "'", '.'],
      amount_no_decimals_with_space_separator: [0, ' ', '.'],
      amount_with_space_separator: [2, ' ', ','],
      amount_with_period_and_space_separator: [2, ' ', '.'],
    };

    return format
      .replace(/<[^>]*>/g, '')
      .replace(/\{\{\s*(\w+)\s*\}\}/, (_, name) => {
        const [decimals, thousands, decimal] = separators[name] ?? separators.amount;
        const [whole, fraction] = (cents / 100).toFixed(decimals).split('.');
        const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, thousands);
        return fraction ? `${grouped}${decimal}${fraction}` : grouped;
      });
  }
}

if (!customElements.get('curtain-configurator')) {
  customElements.define(
    'curtain-configurator',
    class CurtainConfigurator extends HTMLElement {
      connectedCallback() {
        this.config = JSON.parse(this.querySelector('[data-config]').textContent);
        this.form = this.querySelector('[data-form]');
        this.priceElement = this.querySelector('[data-price]');
        this.widthInput = this.querySelector('[data-width]');
        this.widthSlider = this.querySelector('[data-width-slider]');
        this.widthMessage = this.querySelector('[data-width-message]');
        this.widthField = this.widthInput.closest('.curtain-configurator__field');
        this.dropSelect = this.querySelector('[data-drop]');
        this.fabricInputs = [...this.querySelectorAll('[data-fabric]')];
        this.fabricName = this.querySelector('[data-fabric-name]');
        this.submitButton = this.querySelector('[data-submit]');
        this.submitText = this.querySelector('[data-submit-text]');
        this.bar = this.querySelector('[data-bar]');
        this.barPrice = this.querySelector('[data-bar-price]');
        this.barButton = this.querySelector('[data-bar-submit]');
        this.barText = this.querySelector('[data-bar-text]');
        this.cartError = this.querySelector('[data-cart-error]');
        this.isSubmitting = false;
        this.showWidthError = false;

        if (document.querySelector('cart-drawer')) this.submitButton.setAttribute('aria-haspopup', 'dialog');

        // One listener set per instance, removed together when the theme editor re-renders the section.
        this.listeners = new AbortController();
        const { signal } = this.listeners;
        this.widthInput.addEventListener('input', () => this.onWidthInput(), { signal });
        this.widthInput.addEventListener('change', () => this.onWidthChange(), { signal });
        this.widthSlider.addEventListener('input', () => this.onSliderInput(), { signal });
        this.dropSelect.addEventListener('change', () => this.update(), { signal });
        this.fabricInputs.forEach((input) =>
          input.addEventListener('change', () => this.onFabricChange(), { signal })
        );
        this.form.addEventListener('submit', (event) => this.onSubmit(event), { signal });

        // The phone buy bar stands in for the main button whenever that is off screen.
        this.buttonObserver = new IntersectionObserver(([entry]) => this.toggleBar(!entry.isIntersecting));
        this.buttonObserver.observe(this.submitButton);

        // Browsers can restore earlier form values on reload, so start from what is in the form.
        this.applyLinkChoices();
        this.update();
      }

      disconnectedCallback() {
        this.listeners?.abort();
        this.buttonObserver?.disconnect();
      }

      /** Choices made on the home page arrive in the link: ?width=180&drop=200+cm&fabric=Sage */
      applyLinkChoices() {
        const choices = new URLSearchParams(window.location.search);
        const width = choices.get('width');
        if (/^\d{1,4}$/.test(width ?? '')) {
          this.widthInput.value = width;
          this.showWidthError = Boolean(this.parseWidth().error);
        }
        if ([...this.dropSelect.options].some(({ value }) => value === choices.get('drop'))) {
          this.dropSelect.value = choices.get('drop');
        }
        const fabric = this.fabricInputs.find(({ value }) => value === choices.get('fabric'));
        if (fabric) {
          fabric.checked = true;
          customElements.whenDefined('media-gallery').then(() => this.showFabricMedia());
        }
      }

      toggleBar(isVisible) {
        this.bar.classList.toggle('curtain-bar--visible', isVisible);
        this.bar.toggleAttribute('inert', !isVisible);
      }

      onSliderInput() {
        this.widthInput.value = this.widthSlider.value;
        this.showWidthError = false;
        this.update();
      }

      onWidthInput() {
        // While someone is still typing "180", "1" is not a mistake yet. Only a width that typing more
        // digits cannot fix is reported straight away; the rest waits until they leave the field.
        const { error } = this.parseWidth();
        const isTooLarge = error === 'widthRange' && Number(this.widthInput.value) > this.config.maxWidth;
        if (!error) this.showWidthError = false;
        else if (isTooLarge || error === 'widthWhole') this.showWidthError = true;
        this.update();
      }

      onWidthChange() {
        this.showWidthError = Boolean(this.parseWidth().error);
        this.update();
      }

      onFabricChange() {
        this.update();
        this.showFabricMedia();
      }

      parseWidth() {
        return CurtainPricing.parseWidth({
          value: this.widthInput.value,
          badInput: this.widthInput.validity.badInput,
          min: this.config.minWidth,
          max: this.config.maxWidth,
        });
      }

      /** Works out everything that follows from the current width, drop and fabric. */
      getSelection() {
        const { tiers, drops, variants, isShopCurrency } = this.config;
        const drop = this.dropSelect.value;
        const fabric = this.fabricInputs.find((input) => input.checked)?.value ?? null;
        const { width, error } = this.parseWidth();
        const selection = { width, drop, fabric, error, tier: null, variant: null, price: null };
        if (error) return selection;

        const tier = CurtainPricing.findTier(tiers, width);
        if (!tier) return { ...selection, error: 'widthNoPrice' };

        const calculatedPrice = CurtainPricing.calculate(tier, drops.indexOf(drop));
        const variant = CurtainPricing.findVariant(variants, { widthRange: tier.widthRange, drop, fabric });

        // Checkout charges the variant price. If someone changed a tier without updating the variants,
        // show what will really be charged and flag the mismatch for developers.
        if (variant && isShopCurrency && variant.price !== calculatedPrice) {
          console.warn(
            `Curtain pricing is out of sync: tier rules give ${calculatedPrice}, variant ${variant.id} costs ${variant.price}. Re-run setup/seed-store.mjs.`
          );
        }

        return { ...selection, tier, variant, price: variant?.price ?? (isShopCurrency ? calculatedPrice : null) };
      }

      update() {
        const selection = this.getSelection();
        const { strings, moneyFormat } = this.config;
        const priceText = selection.price === null ? '—' : CurtainPricing.formatMoney(selection.price, moneyFormat);

        this.setText(this.priceElement, priceText);
        this.setText(this.fabricName, selection.fabric ?? '');
        this.setText(this.cartError, '');
        this.renderWidthMessage(selection.error);
        this.renderSoldOutSwatches(selection);
        this.setText(this.barPrice, priceText);
        if (selection.width !== null) this.widthSlider.value = selection.width;

        let buttonText = strings.addToCart.replace('[price]', () => priceText);
        let barText = strings.addToCartShort;
        let canSubmit = true;
        if (selection.error) {
          // Stays clickable: submitting moves focus to the width field and explains the problem.
          buttonText = barText = strings.enterWidth;
        } else if (!selection.variant) {
          buttonText = barText = strings.unavailable;
          canSubmit = false;
        } else if (!selection.variant.available) {
          buttonText = barText = strings.soldOut;
          canSubmit = false;
        }
        this.canSubmit = canSubmit;
        this.setText(this.submitText, buttonText);
        this.setText(this.barText, barText);
        this.renderSubmitState();
        return selection;
      }

      renderWidthMessage(error) {
        const isVisible = Boolean(error) && (this.showWidthError || error === 'widthNoPrice');
        this.setText(this.widthMessage, this.config.strings[isVisible ? error : 'widthHint']);
        this.widthField.classList.toggle('curtain-configurator__field--invalid', isVisible);
        if (isVisible) this.widthInput.setAttribute('aria-invalid', 'true');
        else this.widthInput.removeAttribute('aria-invalid');
      }

      renderSoldOutSwatches({ tier, drop }) {
        this.fabricInputs.forEach((input) => {
          const variant =
            tier &&
            CurtainPricing.findVariant(this.config.variants, {
              widthRange: tier.widthRange,
              drop,
              fabric: input.value,
            });
          const isSoldOut = Boolean(tier) && !variant?.available;
          const item = input.closest('.curtain-swatches__item');
          item.classList.toggle('curtain-swatches__item--sold-out', isSoldOut);
          item.querySelector('[data-sold-out]').hidden = !isSoldOut;
        });
      }

      renderSubmitState() {
        [this.submitButton, this.barButton].forEach((button) => {
          button.classList.toggle('loading', this.isSubmitting);
          button.querySelector('.loading__spinner').classList.toggle('hidden', !this.isSubmitting);
          if (this.isSubmitting || !this.canSubmit) button.setAttribute('aria-disabled', 'true');
          else button.removeAttribute('aria-disabled');
        });
      }

      /** Writing only real changes keeps screen readers from repeating an unchanged price. */
      setText(element, text) {
        if (element.textContent.trim() !== text) element.textContent = text;
      }

      showFabricMedia() {
        const fabric = this.fabricInputs.find((input) => input.checked)?.value;
        const mediaId = this.config.variants.find((variant) => variant.fabric === fabric && variant.mediaId)?.mediaId;
        const gallery = document.getElementById(`MediaGallery-${this.dataset.sectionId}`);
        const slide = gallery?.querySelector(`[data-media-id="${this.dataset.sectionId}-${mediaId}"]`);
        if (!slide) return;

        if (gallery.getBoundingClientRect().top > -0.5) {
          gallery.setActiveMedia(slide.dataset.mediaId, false);
          return;
        }
        // Dawn's setActiveMedia scrolls the page up to the image. On a phone that would pull people away
        // from the swatches, so when the gallery is off screen only the slider itself moves.
        slide.parentElement.querySelectorAll('[data-media-id]').forEach((element) => {
          element.classList.toggle('is-active', element === slide);
        });
        slide.parentElement.scrollTo({ left: slide.offsetLeft });
      }

      async onSubmit(event) {
        event.preventDefault();
        if (this.isSubmitting) return;

        this.showWidthError = Boolean(this.parseWidth().error);
        const { width, drop, tier, variant, error } = this.update();
        if (error) {
          this.widthInput.focus();
          return;
        }
        if (!variant?.available) return;

        const cart = document.querySelector('cart-notification') || document.querySelector('cart-drawer');
        this.isSubmitting = true;
        this.renderSubmitState();

        try {
          const body = {
            items: [
              {
                id: variant.id,
                quantity: 1,
                properties: {
                  Width: `${width} cm`,
                  Drop: drop,
                  // Leading underscore: hidden from the cart and checkout, visible to the merchant on the order.
                  _fabric_panels: String(tier.panels),
                },
              },
            ],
          };
          if (cart) {
            // Section Rendering API: the add response brings the refreshed cart HTML with it.
            body.sections = cart.getSectionsToRender().map(({ id }) => id);
            body.sections_url = window.location.pathname;
            cart.setActiveElement(event.submitter ?? this.submitButton);
          }

          const response = await fetch(`${window.routes.cart_add_url}.js`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(body),
          });
          const result = await response.json().catch(() => null);

          if (!response.ok || !result) {
            const description = typeof result?.description === 'string' ? result.description : null;
            publish(PUB_SUB_EVENTS.cartError, {
              source: 'curtain-configurator',
              productVariantId: variant.id,
              errors: result?.errors ?? description,
              message: result?.message,
            });
            this.setText(this.cartError, description || this.config.strings.cartError);
            return;
          }

          if (!cart) {
            window.location.assign(window.routes.cart_url);
            return;
          }

          publish(PUB_SUB_EVENTS.cartUpdate, {
            source: 'curtain-configurator',
            productVariantId: variant.id,
            cartData: result,
          });
          cart.classList.remove('is-empty');
          // Dawn expects a single added line, while adding through "items" returns a list.
          cart.renderContents({ ...result.items[0], sections: result.sections });
        } catch (exception) {
          console.error(exception);
          this.setText(this.cartError, this.config.strings.cartError);
        } finally {
          this.isSubmitting = false;
          this.renderSubmitState();
        }
      }
    }
  );
}
