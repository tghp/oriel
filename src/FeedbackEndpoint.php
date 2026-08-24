<?php

namespace Oriel;

/**
 * Serves the feedback a non-AJAX submission left behind, so the client can
 * render it when a cache answered the redirect and PHP never did.
 *
 * The server-side render stays primary; this is the fallback the bundled JS
 * reaches for when the browser's URL names a feedback query arg the served
 * markup shows no sign of. See ADR-0009 and CONTEXT.md ("feedback hydration").
 *
 * Two properties are load-bearing:
 *
 * - The route is POST only, and the response carries no-cache headers. It
 *   hands one visitor their own errors and values back; nothing may store it.
 *   POST is also the bypass every cache tier in ADR-0006's world already
 *   honors.
 * - The read is ErrorState's ordinary read-once take(), keyed the same way.
 *   Server render and hydration race harmlessly: whoever reads first wins and
 *   the loser finds nothing, which the client treats as "nothing to do".
 *
 * Permission posture follows ADR-0006: the route is open, and the per-visitor
 * state key (cookie token, or user ID) is the capability.
 */
class FeedbackEndpoint
{
    /** Route path, within the same oriel/v1 namespace as /submit. */
    public const ROUTE = '/feedback';

    /**
     * @var FormRegistry
     */
    private $registry;

    /**
     * @var ErrorState
     */
    private $errorState;

    public function __construct(FormRegistry $registry, ErrorState $errorState)
    {
        $this->registry = $registry;
        $this->errorState = $errorState;
    }

    /**
     * Build the feedback response for one form.
     *
     * Returns both flows' feedback at once — the consumed error state and the
     * form's confirmation — because the client already knows from its URL
     * which of the two it came to collect.
     */
    public function respond(string $formId): \WP_REST_Response
    {
        // Before any early return: even a rejection describes this visitor's
        // request and must not be stored on their behalf.
        nocache_headers();

        if ($formId === '') {
            return new \WP_REST_Response([
                'success' => false,
                'message' => 'Missing form ID.',
            ], 400);
        }

        $config = $this->registry->get($formId);

        if ($config === null) {
            return new \WP_REST_Response([
                'success' => false,
                'message' => 'Form not found.',
            ], 404);
        }

        // Consumes the state — deliberately after the validity checks, so a
        // bad request never burns a visitor's one read.
        $state = $this->errorState->take($formId);

        return new \WP_REST_Response([
            'success' => true,
            'errors'  => $state['errors'] ?? [],
            'values'  => $this->fieldValues($config, $state['values'] ?? []),
            'message' => $config['options']['confirmation'] ?? '',
        ], 200);
    }

    /**
     * Narrow submitted data down to values the form has a field for.
     *
     * FormRenderer resolves values per configured field, so anything else in
     * the submitted data — a captcha token, a stray `oriel[...]` key a client
     * invented — never reaches the server-rendered form. Filtering here keeps
     * hydration at parity and leaves the client with nothing to decide.
     *
     * @param array $config Normalized form definition.
     * @param array $values Submitted values, keyed by field ID.
     * @return array<string, mixed>
     */
    private function fieldValues(array $config, array $values): array
    {
        $fieldValues = [];

        foreach ($config['fields'] ?? [] as $field) {
            $fieldId = $field['id'] ?? '';

            if ($fieldId !== '' && array_key_exists($fieldId, $values)) {
                $fieldValues[$fieldId] = $values[$fieldId];
            }
        }

        return $fieldValues;
    }
}
