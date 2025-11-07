/**
 * Auto Quote Widget v1.0
 * Automatically detects VIN numbers on dealership websites and adds quote buttons
 */

(function () {
  'use strict';

  // Configuration
  const CONFIG = {
    apiUrl: 'https://autoquote-backend-client.vercel.app',
    frontendUrl: 'https://autoquote-frontend-client.vercel.app',
    buttonText: '🛡️ Get Quote',
    buttonColor: '#4a90e2',
    buttonHoverColor: '#357abd',
    dealerId: null,
    zipCode: null,
    debug: false
  };

  // Widget State
  const state = {
    vinsDetected: [],
    modalOpen: false,
    currentVin: null
  };

  /**
   * Initialize the widget
   */
  function init(options = {}) {
    // Merge custom options with defaults
    Object.assign(CONFIG, options);

    log('Auto Quote Widget initializing...');

    // Wait for DOM to be ready
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', start);
    } else {
      start();
    }
  }

  /**
   * Start the widget
   */
  function start() {
    log('Starting widget...');

    // Inject styles
    injectStyles();

    // Scan page for VINs
    scanForVins();

    // Create modal container
    createModal();

    // Set up mutation observer to detect dynamically added content
    observePageChanges();

    log(`Widget started. Found ${state.vinsDetected.length} VINs.`);
  }

  /**
   * Scan the page for VIN numbers
   */
  function scanForVins() {
    // VIN regex pattern (17 characters, no I, O, or Q)
    const vinPattern = /\b[A-HJ-NPR-Z0-9]{17}\b/gi;

    // Get all text nodes
    const textNodes = getTextNodes(document.body);

    textNodes.forEach(node => {
      const text = node.nodeValue;
      const matches = text.match(vinPattern);

      if (matches) {
        matches.forEach(vin => {
          // Validate VIN (basic validation)
          if (isValidVin(vin) && !state.vinsDetected.includes(vin)) {
            state.vinsDetected.push(vin);
            addButtonNearVin(node, vin);
          }
        });
      }
    });
  }

  /**
   * Get all text nodes in an element
   */
  function getTextNodes(element) {
    const textNodes = [];
    const walker = document.createTreeWalker(
      element,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode: function (node) {
          // Skip script and style tags
          if (node.parentElement.tagName === 'SCRIPT' ||
            node.parentElement.tagName === 'STYLE') {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );

    let node;
    while (node = walker.nextNode()) {
      textNodes.push(node);
    }

    return textNodes;
  }

  /**
   * Basic VIN validation
   */
  function isValidVin(vin) {
    // Must be exactly 17 characters
    if (vin.length !== 17) return false;

    // Cannot contain I, O, or Q
    if (/[IOQ]/i.test(vin)) return false;

    // Must be alphanumeric
    if (!/^[A-HJ-NPR-Z0-9]+$/i.test(vin)) return false;

    return true;
  }

  /**
   * Add quote button near VIN
   */
  function addButtonNearVin(textNode, vin) {
    const parent = textNode.parentElement;

    // Create button container
    const buttonContainer = document.createElement('span');
    buttonContainer.className = 'auto-quote-button-container';
    buttonContainer.style.cssText = 'margin-left: 10px; display: inline-block;';

    // Create button
    const button = document.createElement('button');
    button.className = 'auto-quote-button';
    button.innerHTML = CONFIG.buttonText;
    button.setAttribute('data-vin', vin);

    // Add click handler
    button.addEventListener('click', function (e) {
      e.preventDefault();
      handleQuoteRequest(vin, button);
    });

    buttonContainer.appendChild(button);

    // Try to insert button after the VIN text
    const vinIndex = textNode.nodeValue.indexOf(vin);
    if (vinIndex !== -1) {
      // Split text node at VIN end position
      const afterVin = textNode.nodeValue.substring(vinIndex + vin.length);
      const beforeAndVin = textNode.nodeValue.substring(0, vinIndex + vin.length);

      // Create new text nodes
      const beforeNode = document.createTextNode(beforeAndVin);
      const afterNode = document.createTextNode(afterVin);

      // Replace original text node
      parent.replaceChild(beforeNode, textNode);
      parent.insertBefore(buttonContainer, beforeNode.nextSibling);
      parent.insertBefore(afterNode, buttonContainer.nextSibling);
    } else {
      // Fallback: append to parent
      parent.appendChild(buttonContainer);
    }

    log(`Button added for VIN: ${vin}`);
  }

  /**
   * Handle quote request
   */
  function handleQuoteRequest(vin, button) {
    log(`Quote requested for VIN: ${vin}`);

    // Disable button
    button.disabled = true;
    button.innerHTML = '⏳ Loading...';

    // Try to extract vehicle data from page
    const vehicleData = extractVehicleData(button, vin);

    // Check if we have ZIP code
    if (!CONFIG.zipCode) {
      // Try to auto-detect ZIP code from location
      detectZipFromLocation(function (zip) {
        if (zip) {
          CONFIG.zipCode = zip;
          log(`ZIP auto-detected: ${zip}`);
          openQuoteModal(vin, vehicleData);
          button.disabled = false;
          button.innerHTML = CONFIG.buttonText;
        } else {
          // Fallback to asking user
          promptForZip(function (zip) {
            if (zip) {
              CONFIG.zipCode = zip;
              openQuoteModal(vin, vehicleData);
            }
            button.disabled = false;
            button.innerHTML = CONFIG.buttonText;
          });
        }
      });
    } else {
      openQuoteModal(vin, vehicleData);
      // Re-enable button
      button.disabled = false;
      button.innerHTML = CONFIG.buttonText;
    }
  }

  /**
   * Detect ZIP code from browser geolocation
   */
  function detectZipFromLocation(callback) {
    log('Attempting to auto-detect ZIP code from location...');

    if (!navigator.geolocation) {
      log('Geolocation not supported by browser');
      callback(null);
      return;
    }

    // Request location with timeout
    navigator.geolocation.getCurrentPosition(
      function (position) {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        log(`Location obtained: ${lat}, ${lng}`);

        // Convert lat/lng to ZIP code
        reverseGeocode(lat, lng, callback);
      },
      function (error) {
        log('Location permission denied or unavailable:', error.message);
        callback(null);
      },
      {
        timeout: 5000,
        maximumAge: 300000 // Cache for 5 minutes
      }
    );
  }

  /**
   * Reverse geocode lat/lng to ZIP code
   */
  function reverseGeocode(lat, lng, callback) {
    // Use OpenStreetMap Nominatim API (free, no API key required)
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&addressdetails=1`;

    fetch(url, {
      headers: {
        'User-Agent': 'AutoQuoteWidget/1.0'
      }
    })
      .then(response => response.json())
      .then(data => {
        log('Geocoding response:', data);

        // Extract ZIP code from response
        const zip = data.address?.postcode || data.address?.postal_code;

        if (zip) {
          // Clean ZIP code (remove country code if present)
          const cleanZip = zip.split('-')[0].replace(/\s/g, '');

          // Validate US ZIP (5 digits)
          if (/^\d{5}$/.test(cleanZip)) {
            log(`ZIP code detected: ${cleanZip}`);
            callback(cleanZip);
          } else {
            log(`Invalid ZIP format: ${cleanZip}`);
            callback(null);
          }
        } else {
          log('No ZIP code in geocoding response');
          callback(null);
        }
      })
      .catch(error => {
        log('Geocoding error:', error);
        callback(null);
      });
  }

  /**
   * Extract vehicle data from page context
   */
  function extractVehicleData(button, vin) {
    const data = {
      vin: vin,
      price: null,
      mileage: null,
      year: null,
      make: null,
      model: null
    };

    // Look for data in nearby elements
    let currentElement = button.parentElement;
    let depth = 0;
    const maxDepth = 5;

    // Search upward in DOM tree
    while (currentElement && depth < maxDepth) {
      const text = currentElement.textContent;

      // Extract price (e.g., $25,000 or $25000)
      const priceMatch = text.match(/\$[\d,]+/);
      if (priceMatch && !data.price) {
        data.price = parseFloat(priceMatch[0].replace(/[$,]/g, ''));
      }

      // Extract mileage (e.g., 50,000 miles or 50000 mi)
      const mileageMatch = text.match(/([\d,]+)\s*(miles?|mi)/i);
      if (mileageMatch && !data.mileage) {
        data.mileage = parseInt(mileageMatch[1].replace(/,/g, ''));
      }

      // Extract year (4 digits)
      const yearMatch = text.match(/\b(19|20)\d{2}\b/);
      if (yearMatch && !data.year) {
        data.year = parseInt(yearMatch[0]);
      }

      currentElement = currentElement.parentElement;
      depth++;
    }

    log('Extracted vehicle data:', data);
    return data;
  }

  /**
   * Prompt user for ZIP code
   */
  function promptForZip(callback) {
    const zip = prompt('Please enter your ZIP code to get quotes:');

    if (zip && /^\d{5}$/.test(zip)) {
      callback(zip);
    } else if (zip) {
      alert('Please enter a valid 5-digit ZIP code.');
      promptForZip(callback);
    } else {
      callback(null);
    }
  }

  /**
   * Open quote modal
   */
  function openQuoteModal(vin, vehicleData) {
    state.currentVin = vin;
    state.modalOpen = true;

    const modal = document.getElementById('auto-quote-modal');
    const iframe = document.getElementById('auto-quote-iframe');

    // Build URL with parameters
    const params = new URLSearchParams({
      vin: vin,
      zip: CONFIG.zipCode || '',
      price: vehicleData.price || '',
      mileage: vehicleData.mileage || '',
      dealer_id: CONFIG.dealerId || ''
    });

    const url = `${CONFIG.frontendUrl}?${params.toString()}`;

    log('Opening modal with URL:', url);

    // Set iframe source
    iframe.src = url;

    // Show modal
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
  }

  /**
   * Close quote modal
   */
  function closeQuoteModal() {
    state.modalOpen = false;

    const modal = document.getElementById('auto-quote-modal');
    const iframe = document.getElementById('auto-quote-iframe');

    // Hide modal
    modal.style.display = 'none';
    document.body.style.overflow = '';

    // Clear iframe
    iframe.src = 'about:blank';

    log('Modal closed');
  }

  /**
   * Create modal container
   */
  function createModal() {
    // Check if modal already exists
    if (document.getElementById('auto-quote-modal')) {
      return;
    }

    // Create modal HTML
    const modalHtml = `
      <div id="auto-quote-modal" class="auto-quote-modal">
        <div class="auto-quote-modal-overlay"></div>
        <div class="auto-quote-modal-content">
          <button class="auto-quote-modal-close" id="auto-quote-close-btn">✕</button>
          <iframe id="auto-quote-iframe" class="auto-quote-iframe"></iframe>
        </div>
      </div>
    `;

    // Add to body
    document.body.insertAdjacentHTML('beforeend', modalHtml);

    // Add event listeners
    document.getElementById('auto-quote-close-btn').addEventListener('click', closeQuoteModal);
    document.getElementById('auto-quote-modal').addEventListener('click', function (e) {
      if (e.target.classList.contains('auto-quote-modal-overlay')) {
        closeQuoteModal();
      }
    });

    // Close on ESC key
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state.modalOpen) {
        closeQuoteModal();
      }
    });
  }

  /**
   * Inject CSS styles
   */
  function injectStyles() {
    const styles = `
      /* Auto Quote Button */
      .auto-quote-button {
        background-color: ${CONFIG.buttonColor};
        color: white;
        border: none;
        padding: 8px 16px;
        font-size: 14px;
        font-weight: 600;
        border-radius: 6px;
        cursor: pointer;
        transition: all 0.3s ease;
        box-shadow: 0 2px 4px rgba(0,0,0,0.1);
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', sans-serif;
      }
      
      .auto-quote-button:hover {
        background-color: ${CONFIG.buttonHoverColor};
        transform: translateY(-1px);
        box-shadow: 0 4px 8px rgba(0,0,0,0.15);
      }
      
      .auto-quote-button:active {
        transform: translateY(0);
      }
      
      .auto-quote-button:disabled {
        background-color: #ccc;
        cursor: not-allowed;
        transform: none;
      }
      
      /* Modal */
      .auto-quote-modal {
        display: none;
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        z-index: 999999;
        align-items: center;
        justify-content: center;
      }
      
      .auto-quote-modal-overlay {
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background-color: rgba(0, 0, 0, 0.7);
        backdrop-filter: blur(2px);
      }
      
      .auto-quote-modal-content {
        position: relative;
        width: 90%;
        max-width: 1200px;
        height: 90%;
        background-color: white;
        border-radius: 12px;
        box-shadow: 0 20px 60px rgba(0,0,0,0.3);
        overflow: hidden;
        animation: modalSlideIn 0.3s ease;
      }
      
      @keyframes modalSlideIn {
        from {
          opacity: 0;
          transform: scale(0.95) translateY(20px);
        }
        to {
          opacity: 1;
          transform: scale(1) translateY(0);
        }
      }
      
      .auto-quote-modal-close {
        position: absolute;
        top: 15px;
        right: 15px;
        background-color: rgba(0, 0, 0, 0.5);
        color: white;
        border: none;
        width: 36px;
        height: 36px;
        border-radius: 50%;
        font-size: 20px;
        cursor: pointer;
        z-index: 10;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: all 0.2s ease;
      }
      
      .auto-quote-modal-close:hover {
        background-color: rgba(0, 0, 0, 0.8);
        transform: rotate(90deg);
      }
      
      .auto-quote-iframe {
        width: 100%;
        height: 100%;
        border: none;
      }
      
      /* Mobile responsive */
      @media (max-width: 768px) {
        .auto-quote-modal-content {
          width: 95%;
          height: 95%;
        }
        
        .auto-quote-button {
          font-size: 12px;
          padding: 6px 12px;
        }
      }
    `;

    const styleSheet = document.createElement('style');
    styleSheet.textContent = styles;
    document.head.appendChild(styleSheet);
  }

  /**
   * Observe page changes for dynamically added content
   */
  function observePageChanges() {
    const observer = new MutationObserver(function (mutations) {
      let shouldRescan = false;

      mutations.forEach(function (mutation) {
        if (mutation.addedNodes.length > 0) {
          shouldRescan = true;
        }
      });

      if (shouldRescan) {
        // Debounce rescanning
        clearTimeout(observer.rescanTimeout);
        observer.rescanTimeout = setTimeout(function () {
          log('Page changed, rescanning for VINs...');
          scanForVins();
        }, 500);
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  /**
   * Debug logging
   */
  function log(...args) {
    if (CONFIG.debug) {
      console.log('[Auto Quote Widget]', ...args);
    }
  }

  // Export public API
  window.AutoQuoteWidget = {
    init: init,
    version: '1.0.0'
  };

  log('Auto Quote Widget loaded');

})();