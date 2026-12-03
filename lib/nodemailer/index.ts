import nodemailer from 'nodemailer';
import { isWorkersRuntime } from "@/database/mongoose";

const hasEmailConfig = Boolean(process.env.NODEMAILER_EMAIL && process.env.NODEMAILER_PASSWORD);

if (!hasEmailConfig) {
    console.warn('⚠️ Email credentials are not configured. Password reset emails are disabled until NODEMAILER_EMAIL and NODEMAILER_PASSWORD are set.');
}

// The transporter is created lazily on first use. Creating the SMTP pool (and
// calling verify) at module scope uses setImmediate/network I/O during global
// scope evaluation, which Cloudflare Workers rejects when the script is
// uploaded. Node/Vercel behaviour is unchanged.
type Transporter = ReturnType<typeof nodemailer.createTransport>;
let transporterInstance: Transporter | null = null;

function getTransporter(): Transporter {
    // A Workers socket belongs to the request that opened it, so a pool cached for the next
    // request would fail there: open one plain SMTP connection per send instead.
    if (isWorkersRuntime()) {
        return nodemailer.createTransport({
            service: 'gmail',
            auth: { user: process.env.NODEMAILER_EMAIL!, pass: process.env.NODEMAILER_PASSWORD! },
        });
    }
    if (!transporterInstance) {
        transporterInstance = nodemailer.createTransport({
            service: 'gmail',
            auth: {
                user: process.env.NODEMAILER_EMAIL!,
                pass: process.env.NODEMAILER_PASSWORD!,
            },
            // Keep the pool small because email volume is low in this app.
            pool: true,
            maxConnections: 1,
            maxMessages: 3,
        });
        transporterInstance.verify((error) => {
            if (error) {
                console.error('❌ Nodemailer transporter verification failed:', error);
            } else {
                console.log('✅ Nodemailer transporter is ready to send emails');
            }
        });
    }
    return transporterInstance;
}

export const transporter: Transporter | null = hasEmailConfig
    ? (new Proxy({} as Transporter, {
        get(_target, prop) {
            const instance = getTransporter();
            const value = Reflect.get(instance, prop, instance);
            return typeof value === 'function' ? value.bind(instance) : value;
        },
    }))
    : null;
