(function setupContactForm() {
  const form = document.getElementById('contact-form');
  if (!form) return;

  const submitButton = form.querySelector('.contact-submit');
  const note = form.querySelector('.contact-note');
  const originalButtonText = submitButton.innerHTML;

  form.addEventListener('submit', async function (event) {
    event.preventDefault();

    const name = document.getElementById('contact-name').value.trim();
    const email = document.getElementById('contact-sender').value.trim();
    const message = document.getElementById('contact-message').value.trim();

    if (!name || !email || !message) {
      note.textContent = 'Please fill in all fields before sending.';
      return;
    }

    if (!window.emailjs) {
      note.textContent = 'Email service could not load. Please refresh and try again.';
      return;
    }

    submitButton.disabled = true;
    submitButton.textContent = 'Sending...';
    note.textContent = 'Sending your message...';

    try {
      await window.emailjs.send(
        'service_8se6x1h',
        'template_b5f6en9',
        {
          from_name: name,
          from_email: email,
          message: message,
          reply_to: email
        },
        { publicKey: 'glS17-dpeTniPqt75' }
      );

      note.textContent = 'Message sent successfully! I will get back to you soon.';
      form.reset();
    } catch (error) {
      console.error('EmailJS contact form error:', error);
      note.textContent = 'Message could not be sent. Please try again or email me directly.';
    } finally {
      submitButton.disabled = false;
      submitButton.innerHTML = originalButtonText;
    }
  });
})();
