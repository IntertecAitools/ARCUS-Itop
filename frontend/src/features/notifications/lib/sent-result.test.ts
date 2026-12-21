import { describe, expect, it } from 'vitest';
import { sentTone } from './sent-result';

describe('sentTone', () => {
  it('reads a sent email as good', () => {
    expect(sentTone('Sent')).toBe('good');
    expect(sentTone('TEST - Notification sent (me@example.test)')).toBe('good');
  });

  it('reads a queued email as neutral, not as a failure', () => {
    expect(sentTone('Pending')).toBe('neutral');
    expect(sentTone('Notification pending')).toBe('neutral');
  });

  it('reads every failure as bad, including "not sent", which contains "sent"', () => {
    expect(sentTone('Notification was not sent: no recipient')).toBe('bad');
    expect(sentTone('Errors: Could not connect to the SMTP server')).toBe('bad');
    expect(sentTone('Error: more details in the log for email "12"')).toBe('bad');
    expect(sentTone('Sending eMail failed.')).toBe('bad');
    expect(sentTone('Failed to process async task. Remaining retries: 3. Next retry in 120s')).toBe('bad');
  });

  it('leaves an empty or unknown result uncoloured', () => {
    expect(sentTone('')).toBe('neutral');
    expect(sentTone('Something else')).toBe('neutral');
  });
});
