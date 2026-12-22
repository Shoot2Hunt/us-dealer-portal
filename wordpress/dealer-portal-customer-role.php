/*
 * Dealer Portal: Net 30 Dealer role
 *
 * A snippet for the Code Snippets plugin (Snippets → Add New, type PHP, "Run snippet
 * everywhere"). Paste everything in this file, then Save Changes and Activate.
 *
 * Gives dealers on Net terms in the dealer portal the "Net 30 Dealer" role, and takes it away
 * when their terms end. WooCommerce's REST API can't change a customer's role, so the portal
 * sets the customer meta `_dealer_portal_net30` ("yes" or "no") through it instead, and this
 * snippet applies the role whenever the portal creates or updates the customer. The role the
 * customer had before is remembered and put back when "no" arrives. Staff are never touched.
 *
 * The role is found by its name, "Net 30 Dealer", and created (with the Customer role's
 * permissions) if the store has none. To use a role with another name instead, put its slug
 * between the quotes below, e.g. 'wholesale_net30'.
 */
$dealer_portal_net30_role_slug = '';

if (!function_exists('dealer_portal_net30_role')) {
    /** The Net 30 role's slug: the one set above, or the role whose name is "Net 30 Dealer". */
    function dealer_portal_net30_role($slug = '') {
        if ($slug && get_role($slug)) return $slug;
        foreach (wp_roles()->get_names() as $role => $name) {
            if (strcasecmp(trim(translate_user_role($name)), 'Net 30 Dealer') === 0 || strcasecmp(trim($name), 'Net 30 Dealer') === 0) return $role;
        }
        return null;
    }

    function dealer_portal_apply_net30_role($user_id, $slug = '') {
        $flag = get_user_meta($user_id, '_dealer_portal_net30', true);
        if ($flag !== 'yes' && $flag !== 'no') return;
        $role = dealer_portal_net30_role($slug);
        $user = get_userdata($user_id);
        if (!$role || !$user) return;
        // Never change staff.
        if (user_can($user, 'manage_woocommerce') || user_can($user, 'edit_posts')) return;

        $has = in_array($role, (array) $user->roles, true);
        if ($flag === 'yes' && !$has) {
            update_user_meta($user_id, '_dealer_portal_role_before_net30', implode(',', (array) $user->roles));
            $user->set_role($role);
        } elseif ($flag === 'no' && $has) {
            $before = array_filter(explode(',', (string) get_user_meta($user_id, '_dealer_portal_role_before_net30', true)), 'get_role');
            $user->set_role($before ? array_shift($before) : 'customer');
            foreach ($before as $extra) $user->add_role($extra);
            delete_user_meta($user_id, '_dealer_portal_role_before_net30');
        }
    }

    // Create the "Net 30 Dealer" role if the store doesn't have one, with the same permissions as
    // WooCommerce's Customer role. Saved once; after that this only checks that it exists.
    add_action('init', function () use ($dealer_portal_net30_role_slug) {
        if (dealer_portal_net30_role($dealer_portal_net30_role_slug)) return;
        $customer = get_role('customer');
        add_role('net_30_dealer', 'Net 30 Dealer', $customer ? $customer->capabilities : ['read' => true]);
    });

    // The portal creates and updates customers through /wp-json/wc/v3/customers.
    add_action('woocommerce_rest_insert_customer', function ($user) use ($dealer_portal_net30_role_slug) {
        if ($user instanceof WP_User) dealer_portal_apply_net30_role($user->ID, $dealer_portal_net30_role_slug);
    }, 20);
}
