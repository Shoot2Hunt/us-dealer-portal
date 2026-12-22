<?php
/**
 * Plugin Name: Dealer Portal Customer Role
 * Description: Gives dealers on Net terms in the dealer portal the "Net 30 Dealer" role, and takes it away when their terms end.
 * Version: 1.0.0
 *
 * Install: copy to wp-content/mu-plugins/ on each store. Nothing to configure if the store has
 * a role named "Net 30 Dealer". If the role has another name, add to wp-config.php its slug:
 *   define('DEALER_PORTAL_NET30_ROLE', 'net_30_dealer');
 *
 * How it works: WooCommerce's REST API can't change a customer's role, so the portal sets the
 * customer meta `_dealer_portal_net30` ("yes" or "no") through it instead, and this plugin
 * applies the role whenever the portal creates or updates the customer. The role the customer
 * had before is remembered and put back when "no" arrives. Staff accounts are never touched.
 */

if (!defined('ABSPATH')) exit;

/** The Net 30 role's slug: the wp-config constant, or the role whose name is "Net 30 Dealer". */
function dealer_portal_net30_role() {
    if (defined('DEALER_PORTAL_NET30_ROLE') && get_role(DEALER_PORTAL_NET30_ROLE)) return DEALER_PORTAL_NET30_ROLE;
    foreach (wp_roles()->get_names() as $slug => $name) {
        if (strcasecmp(trim(translate_user_role($name)), 'Net 30 Dealer') === 0 || strcasecmp(trim($name), 'Net 30 Dealer') === 0) return $slug;
    }
    return null;
}

function dealer_portal_apply_net30_role($user_id) {
    $flag = get_user_meta($user_id, '_dealer_portal_net30', true);
    if ($flag !== 'yes' && $flag !== 'no') return;
    $role = dealer_portal_net30_role();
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

// The portal creates and updates customers through /wp-json/wc/v3/customers.
add_action('woocommerce_rest_insert_customer', function ($user) {
    if ($user instanceof WP_User) dealer_portal_apply_net30_role($user->ID);
}, 20);
