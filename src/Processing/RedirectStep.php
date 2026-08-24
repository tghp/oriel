<?php

namespace Oriel\Processing;

use Oriel\Plugin;

class RedirectStep implements StepInterface
{
    public function process(ProcessingContext $context): ProcessingContext
    {
        // REST responses are handled by RestResponseStep.
        if ($context->isRest) {
            return $context;
        }

        $baseUrl = strtok(home_url($_SERVER['REQUEST_URI'] ?? ''), '?');

        if (!empty($context->errors)) {
            // Stored before wp_redirect() so the state cookie rides along on
            // the 302 for anonymous visitors.
            Plugin::instance()->getErrorState()->store($context->formId, [
                'errors' => $context->errors,
                'values' => $context->submittedData,
            ]);

            $redirectUrl = add_query_arg('oriel-errors', $context->formId, $baseUrl);
            wp_redirect($redirectUrl);
            exit;
        }

        $redirect = $context->formConfig['options']['redirect'] ?? '';

        if ($redirect) {
            wp_redirect($redirect);
        } else {
            $redirectUrl = add_query_arg('oriel-submitted', $context->formId, $baseUrl);
            wp_redirect($redirectUrl);
        }

        exit;
    }
}
