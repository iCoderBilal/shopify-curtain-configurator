/* Home page price bar. Uses CurtainPricing from curtain-configurator.js, so both pages share one set of rules. */
if (!customElements.get('curtain-quote')) {
  customElements.define(
    'curtain-quote',
    class CurtainQuote extends HTMLElement {
      connectedCallback() {
        this.config = JSON.parse(this.querySelector('[data-config]').textContent);
        this.form = this.querySelector('[data-form]');
        this.widthInput = this.querySelector('[data-width]');
        this.widthField = this.widthInput.closest('.curtain-configurator__field');
        this.widthMessage = this.querySelector('[data-width-message]');
        this.dropSelect = this.querySelector('[data-drop]');
        this.fabricSelect = this.querySelector('[data-fabric-select]');
        this.priceElement = this.querySelector('[data-price]');

        this.listeners = new AbortController();
        const { signal } = this.listeners;
        this.widthInput.addEventListener('input', () => this.update(), { signal });
        this.widthInput.addEventListener('change', () => this.update({ showError: true }), { signal });
        this.dropSelect.addEventListener('change', () => this.update(), { signal });
        this.fabricSelect.addEventListener('change', () => this.update(), { signal });
        this.form.addEventListener('submit', (event) => this.onSubmit(event), { signal });
        this.update();
      }

      disconnectedCallback() {
        this.listeners?.abort();
      }

      update({ showError = false } = {}) {
        const { tiers, drops, variants, minWidth, maxWidth, moneyFormat, isShopCurrency, strings } = this.config;
        let { width, error } = CurtainPricing.parseWidth({
          value: this.widthInput.value,
          badInput: this.widthInput.validity.badInput,
          min: minWidth,
          max: maxWidth,
        });
        const tier = error ? null : CurtainPricing.findTier(tiers, width);
        if (!error && !tier) error = 'widthNoPrice';

        let price = null;
        if (tier) {
          const drop = this.dropSelect.value;
          const variant = CurtainPricing.findVariant(variants, {
            widthRange: tier.widthRange,
            drop,
            fabric: this.fabricSelect.value,
          });
          if (variant) price = variant.price;
          else if (isShopCurrency) price = CurtainPricing.calculate(tier, drops.indexOf(drop));
        }

        this.setText(this.priceElement, price === null ? '—' : CurtainPricing.formatMoney(price, moneyFormat));

        // Typing more digits can't fix a width that is already too large, so that is reported straight away.
        const isVisible = Boolean(error) && (showError || Number(this.widthInput.value) > maxWidth);
        this.setText(this.widthMessage, strings[isVisible ? error : 'widthHint']);
        this.widthField.classList.toggle('curtain-configurator__field--invalid', isVisible);
        if (isVisible) this.widthInput.setAttribute('aria-invalid', 'true');
        else this.widthInput.removeAttribute('aria-invalid');
        return error;
      }

      onSubmit(event) {
        if (!this.update({ showError: true })) return;
        event.preventDefault();
        this.widthInput.focus();
      }

      setText(element, text) {
        if (element.textContent.trim() !== text) element.textContent = text;
      }
    }
  );
}
