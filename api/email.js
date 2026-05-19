import nodemailer from 'nodemailer';

const transporter = process.env.SMTP_USER ? nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS
  }
}) : null;

export async function sendConfirmationEmail(email, name, booking_id, date, time, reason) {
  if (!transporter || !email) return;

  const mailOptions = {
    from: process.env.SMTP_USER,
    to: email,
    subject: 'Appointment Confirmation - ClearSmile Dental Clinic',
    html: `
      <div style="font-family: Arial, sans-serif; color: #333; line-height: 1.6; max-width: 600px; margin: 0 auto;">
        <p>Dear ${name},</p>
        <p>Your appointment has been successfully confirmed. Please find your booking details below:</p>
        
        <div style="background-color: #f8f9fa; padding: 20px; border-radius: 8px; margin: 20px 0; border: 1px solid #e9ecef;">
          <h3 style="margin-top: 0; color: #0d9488;">Appointment Details</h3>
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="padding: 5px 0; width: 140px; font-weight: bold; color: #555;">Booking ID</td>
              <td style="padding: 5px 10px; width: 10px;">:</td>
              <td style="padding: 5px 0; color: #222;">${booking_id}</td>
            </tr>
            <tr>
              <td style="padding: 5px 0; font-weight: bold; color: #555;">Date</td>
              <td style="padding: 5px 10px;">:</td>
              <td style="padding: 5px 0; color: #222;">${date}</td>
            </tr>
            <tr>
              <td style="padding: 5px 0; font-weight: bold; color: #555;">Time</td>
              <td style="padding: 5px 10px;">:</td>
              <td style="padding: 5px 0; color: #222;">${time}</td>
            </tr>
            <tr>
              <td style="padding: 5px 0; font-weight: bold; color: #555;">Service</td>
              <td style="padding: 5px 10px;">:</td>
              <td style="padding: 5px 0; color: #222;">${reason}</td>
            </tr>

          </table>
        </div>

        <table style="width: 100%; margin-bottom: 20px;">
          <tr>
            <td style="width: 140px; font-weight: bold; color: #555; padding: 3px 0;">Clinic Address</td>
            <td style="width: 10px; padding: 3px 10px;">:</td>
            <td style="padding: 3px 0;">Behind CIC - Gate 2</td>
          </tr>
          <tr>
            <td style="font-weight: bold; color: #555; padding: 3px 0;">Contact Number</td>
            <td style="padding: 3px 10px;">:</td>
            <td style="padding: 3px 0;">01095084423</td>
          </tr>
        </table>

        <p>We look forward to welcoming you to ClearSmile Dental Clinic.</p>
        <br>
        <p style="margin: 0;">Best regards,</p>
        <p style="margin: 5px 0 0 0; font-weight: bold; color: #0d9488;">ClearSmile Dental Team</p>
      </div>
    `
  };

  try {
    await transporter.sendMail(mailOptions);
    return true;
  } catch (err) {
    console.error('Email sending error:', err);
    return false;
  }
}
