'use server';

import { auth } from "@/lib/better-auth/auth";
import { headers } from "next/headers";
import { INVESTMENT_GOALS, PREFERRED_INDUSTRIES, RISK_TOLERANCE_OPTIONS } from "@/lib/constants";
import countryList from "react-select-country-list";
import { isClientRateLimited, isRateLimited, signUpLimitPerIp } from "@/lib/rate-limit";
import { getTranslations } from "next-intl/server";

const isOption = (options: readonly { value: string }[], value: unknown) => options.some((o) => o.value === value);
const COUNTRY_CODES = new Set(countryList().getValues()); // the same list the sign-up country picker shows

export const signUpWithEmail = async ({ email, password, fullName, country, investmentGoals, riskTolerance, preferredIndustry }: SignUpFormData) => {
    const t = await getTranslations('Errors');
    // These fields are stored on the user, so only accept the form's own values
    if (typeof fullName !== 'string' || !fullName.trim() || fullName.length > 80
        || typeof country !== 'string' || !COUNTRY_CODES.has(country)
        || !isOption(INVESTMENT_GOALS, investmentGoals)
        || !isOption(RISK_TOLERANCE_OPTIONS, riskTolerance)
        || !isOption(PREFERRED_INDUSTRIES, preferredIndustry)) {
        return { success: false, error: t('signUpFailed') };
    }
    // Each sign-up creates an account. Per client, and per address like sign-in
    if (await isClientRateLimited('sign-up', signUpLimitPerIp(), 60 * 60)
        || await isRateLimited(`sign-up:email:${String(email).trim().toLowerCase()}`, 3, 60 * 60)) {
        return { success: false, error: t('tooManyAttempts') };
    }
    try {
        await auth.api.signUpEmail({ body: { email, password, name: fullName, country, investmentGoals, riskTolerance, preferredIndustry } })

        // Not the response: it carries the session token, which belongs only in the httpOnly cookie
        return { success: true }
    } catch (e) {
        console.log('Sign up failed', e)
        return { success: false, error: t('signUpFailed') }
    }
}

export const signInWithEmail = async ({ email, password }: SignInFormData) => {
    const t = await getTranslations('Errors');
    // Per IP against credential stuffing, per account against guessing one password from many IPs
    if (await isClientRateLimited('sign-in', 20, 10 * 60)
        || await isRateLimited(`sign-in:email:${String(email).trim().toLowerCase()}`, 10, 10 * 60)) {
        return { success: false, error: t('tooManyAttempts') };
    }
    try {
        const response = await auth.api.signInEmail({ body: { email, password } })

        // Update lastActiveAt
        if (response) {
            try {
                // Dynamic import or ensure path is correct
                const { connectToDatabase } = await import("@/database/mongoose");
                const mongoose = await connectToDatabase();
                const db = mongoose.connection.db;
                if (db) {
                    // The address Better Auth signed in, never the raw value the browser sent
                    await db.collection('user').updateOne(
                        { email: response.user.email },
                        { $set: { lastActiveAt: new Date() } }
                    );
                }
            } catch (err) {
                console.error("Failed to update lastActiveAt", err);
            }
        }

        // Not the response: it carries the session token, which belongs only in the httpOnly cookie
        return { success: true }
    } catch (e) {
        console.log('Sign in failed', e)
        return { success: false, error: t('signInFailed') }
    }
}

export const signInWithSocial = async (provider: 'google' | 'github') => {
    try {
        const { url } = await auth.api.signInSocial({
            body: { provider, callbackURL: '/dashboard', errorCallbackURL: '/sign-in' },
        });
        return { success: true, url }
    } catch (e) {
        console.log('Social sign in failed', e)
        const t = await getTranslations('Errors');
        return { success: false, error: t('socialSignInUnavailable', { provider: provider === 'google' ? 'Google' : 'GitHub' }) }
    }
}

export const requestPasswordResetEmail =async ({ email }: { email: string }) => {
    const t = await getTranslations('Errors');
    if (!process.env.NODEMAILER_EMAIL || !process.env.NODEMAILER_PASSWORD) {
        return { success: false, error: t('resetEmailNotConfigured') }
    }
    // Every request sends a real email from our Gmail; unlimited requests could exhaust its daily quota
    if (await isRateLimited(`reset:email:${String(email).trim().toLowerCase()}`, 3, 60 * 60)
        || await isClientRateLimited('reset', 10, 60 * 60)) {
        return { success: false, error: t('tooManyAttempts') };
    }

    try {
        const configuredBaseUrl = process.env.BETTER_AUTH_URL;
        const baseUrl = configuredBaseUrl || (
            process.env.NODE_ENV !== 'production' ? 'http://localhost:3000' : null
        );

        if (!baseUrl) {
            return {
                success: false,
                error: t('resetBaseUrlMissing'),
            }
        }

        await auth.api.requestPasswordReset({
            body: {
                email,
                redirectTo: `${baseUrl}/reset-password`,
            },
        });

        return { success: true }
    } catch (e) {
        console.log('Password reset request failed', e)
        return { success: false, error: t('resetEmailFailed') }
    }
}

export const resetPasswordWithToken = async (
    { token, newPassword }: { token: string; newPassword: string }
) => {
    try {
        await auth.api.resetPassword({
            body: {
                token,
                newPassword,
            },
        });

        return { success: true }
    } catch (e) {
        console.log('Password reset failed', e)
        const t = await getTranslations('Errors');
        return { success: false, error: t('resetLinkInvalid') }
    }
}

export const signOut = async () => {
    try {
        await auth.api.signOut({ headers: await headers() });
    } catch (e) {
        console.log('Sign out failed', e)
        const t = await getTranslations('Errors');
        return { success: false, error: t('signOutFailed') }
    }
}

