/*
 * Customer statuses (roles) for WooCommerce
 *
 * A snippet for the Code Snippets plugin (Snippets → Add New, type PHP, "Only run in
 * administration area"). Paste everything in this file, then Save Changes and Activate.
 *
 * Adds Users → Customer statuses, where an administrator can:
 *  - add a status (a WordPress role, e.g. "Net 30 Dealer" or "Wholesale"), starting with the
 *    same permissions as an existing role (Customer by default), so customers keep logging in,
 *    seeing their orders and managing their account;
 *  - delete a status added here. Anyone who has it is moved to Customer first.
 * Built-in roles (Administrator, Shop manager, Customer…) are never changed.
 *
 * Give a customer a status from Users → edit the user → Role, or from Users → All Users →
 * tick them → "Change role to…".
 */

if (!function_exists('dp_customer_statuses_page')) {
    // Roles added on this page (slug => name), so only those can be deleted here.
    function dp_customer_statuses_added() {
        return (array) get_option('dp_customer_statuses', []);
    }

    function dp_customer_statuses_page() {
        if (!current_user_can('promote_users')) wp_die('You are not allowed to manage customer statuses.');
        $notice = '';
        $error = '';

        if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['dp_action'])) {
            check_admin_referer('dp_customer_statuses');
            $added = dp_customer_statuses_added();

            if ($_POST['dp_action'] === 'add') {
                $name = sanitize_text_field(wp_unslash($_POST['dp_name'] ?? ''));
                $slug = sanitize_key(str_replace([' ', '-'], '_', strtolower($name)));
                $base = get_role(sanitize_key(wp_unslash($_POST['dp_base'] ?? 'customer')));
                if ($name === '' || $slug === '') {
                    $error = 'Enter a name for the status.';
                } elseif (get_role($slug) || in_array(strtolower($name), array_map('strtolower', wp_roles()->get_names()), true)) {
                    $error = "There's already a status called “{$name}”.";
                } elseif (!$base) {
                    $error = 'Pick which status to copy permissions from.';
                } else {
                    // Never hand out admin-level permissions through this page.
                    $caps = array_diff_key($base->capabilities, array_flip(['manage_options', 'promote_users', 'edit_users', 'create_users', 'delete_users', 'install_plugins', 'activate_plugins', 'edit_plugins', 'manage_woocommerce', 'edit_posts', 'unfiltered_html']));
                    add_role($slug, $name, $caps);
                    $added[$slug] = $name;
                    update_option('dp_customer_statuses', $added, false);
                    $notice = "Added “{$name}”.";
                }
            }

            if ($_POST['dp_action'] === 'delete') {
                $slug = sanitize_key(wp_unslash($_POST['dp_slug'] ?? ''));
                if (!isset($added[$slug])) {
                    $error = 'Only statuses added on this page can be deleted here.';
                } else {
                    $moved = 0;
                    foreach (get_users(['role' => $slug, 'fields' => 'all']) as $user) {
                        $user->remove_role($slug);
                        if (!$user->roles) $user->set_role('customer');
                        $moved++;
                    }
                    remove_role($slug);
                    $name = $added[$slug];
                    unset($added[$slug]);
                    update_option('dp_customer_statuses', $added, false);
                    $notice = "Deleted “{$name}”." . ($moved ? " {$moved} customer" . ($moved === 1 ? ' was' : 's were') . ' moved to Customer.' : '');
                }
            }
        }

        $added = dp_customer_statuses_added();
        $counts = count_users()['avail_roles'];
        ?>
        <div class="wrap">
            <h1>Customer statuses</h1>
            <p>Statuses are WordPress roles. Give a customer one from <strong>Users → edit the user → Role</strong>.</p>
            <?php if ($notice) : ?><div class="notice notice-success"><p><?php echo esc_html($notice); ?></p></div><?php endif; ?>
            <?php if ($error) : ?><div class="notice notice-error"><p><?php echo esc_html($error); ?></p></div><?php endif; ?>

            <h2>Add a status</h2>
            <form method="post">
                <?php wp_nonce_field('dp_customer_statuses'); ?>
                <input type="hidden" name="dp_action" value="add">
                <table class="form-table" role="presentation">
                    <tr>
                        <th scope="row"><label for="dp_name">Name</label></th>
                        <td><input name="dp_name" id="dp_name" type="text" class="regular-text" placeholder="e.g. Net 30 Dealer" required maxlength="60"></td>
                    </tr>
                    <tr>
                        <th scope="row"><label for="dp_base">Same permissions as</label></th>
                        <td>
                            <select name="dp_base" id="dp_base">
                                <?php foreach (wp_roles()->get_names() as $slug => $name) : if (in_array($slug, ['administrator', 'shop_manager', 'editor', 'author'], true)) continue; ?>
                                    <option value="<?php echo esc_attr($slug); ?>" <?php selected($slug, 'customer'); ?>><?php echo esc_html(translate_user_role($name)); ?></option>
                                <?php endforeach; ?>
                            </select>
                            <p class="description">Customer is right for almost every status: they can log in, see their orders and manage their account.</p>
                        </td>
                    </tr>
                </table>
                <?php submit_button('Add status'); ?>
            </form>

            <h2>All statuses</h2>
            <table class="widefat striped" style="max-width: 700px">
                <thead><tr><th>Name</th><th>Slug</th><th>Users</th><th></th></tr></thead>
                <tbody>
                <?php foreach (wp_roles()->get_names() as $slug => $name) : ?>
                    <tr>
                        <td><?php echo esc_html(translate_user_role($name)); ?></td>
                        <td><code><?php echo esc_html($slug); ?></code></td>
                        <td><?php echo (int) ($counts[$slug] ?? 0); ?></td>
                        <td>
                            <?php if (isset($added[$slug])) : ?>
                                <form method="post" onsubmit="return confirm('Delete this status? Anyone who has it is moved to Customer.');">
                                    <?php wp_nonce_field('dp_customer_statuses'); ?>
                                    <input type="hidden" name="dp_action" value="delete">
                                    <input type="hidden" name="dp_slug" value="<?php echo esc_attr($slug); ?>">
                                    <button class="button-link button-link-delete">Delete</button>
                                </form>
                            <?php else : ?>
                                <span class="description" title="Built in, or added by another plugin or snippet">Can't delete here</span>
                            <?php endif; ?>
                        </td>
                    </tr>
                <?php endforeach; ?>
                </tbody>
            </table>
        </div>
        <?php
    }

    add_action('admin_menu', function () {
        add_users_page('Customer statuses', 'Customer statuses', 'promote_users', 'dp-customer-statuses', 'dp_customer_statuses_page');
    });
}
