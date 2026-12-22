/*
 * Custom order statuses for WooCommerce
 *
 * A snippet for the Code Snippets plugin (Snippets → Add New, type PHP, "Run snippet
 * everywhere": the statuses must exist on the front end and in the REST API too, not only in
 * the admin area). Paste everything in this file, then Save Changes and Activate.
 *
 * Adds WooCommerce → Order statuses, where a shop manager or administrator can:
 *  - add an order status (e.g. "Awaiting FFL" or "Ready for pickup") with a colour, and choose
 *    whether it reserves stock like On hold and whether it counts as paid in sales reports;
 *  - delete a status added here. Orders that have it are moved to another status first.
 * Statuses from WooCommerce or other plugins (e.g. the store's "Dealer Order") are listed but
 * never changed.
 *
 * Use a status from the order screen's Status dropdown, or from Orders → tick orders → the
 * "Change status to…" bulk action. The dealer portal sees new statuses through the REST API.
 */

if (!function_exists('dp_order_statuses')) {
    /** Statuses added on this page: slug (without "wc-") => [name, color, stock, paid]. */
    function dp_order_statuses() {
        return (array) get_option('dp_order_statuses', []);
    }

    // Register each status so WordPress and WooCommerce know it.
    add_action('init', function () {
        foreach (dp_order_statuses() as $slug => $s) {
            register_post_status("wc-{$slug}", [
                'label'                     => $s['name'],
                'public'                    => false,
                'exclude_from_search'       => false,
                'show_in_admin_all_list'    => true,
                'show_in_admin_status_list' => true,
                /* translators: %s: number of orders */
                'label_count'               => _n_noop($s['name'] . ' <span class="count">(%s)</span>', $s['name'] . ' <span class="count">(%s)</span>'),
            ]);
        }
    });

    // Add them to WooCommerce's list of statuses (order screen dropdown, REST API, reports).
    add_filter('wc_order_statuses', function ($statuses) {
        foreach (dp_order_statuses() as $slug => $s) $statuses["wc-{$slug}"] = $s['name'];
        return $statuses;
    });

    // "Change status to …" bulk actions on the orders list (classic and HPOS screens).
    $dp_bulk = function ($actions) {
        foreach (dp_order_statuses() as $slug => $s) $actions["mark_{$slug}"] = 'Change status to ' . strtolower($s['name']);
        return $actions;
    };
    add_filter('bulk_actions-edit-shop_order', $dp_bulk, 20);
    add_filter('bulk_actions-woocommerce_page_wc-orders', $dp_bulk, 20);

    // Statuses that count as paid (sales reports, "paid" checks), and ones that reserve stock.
    add_filter('woocommerce_order_is_paid_statuses', function ($paid) {
        foreach (dp_order_statuses() as $slug => $s) if (!empty($s['paid'])) $paid[] = $slug;
        return $paid;
    });
    add_action('init', function () {
        foreach (dp_order_statuses() as $slug => $s) {
            if (!empty($s['stock'])) add_action("woocommerce_order_status_{$slug}", 'wc_maybe_reduce_stock_levels');
        }
    });

    // Colour the status labels on the orders list.
    add_action('admin_head', function () {
        $css = '';
        foreach (dp_order_statuses() as $slug => $s) {
            $color = sanitize_hex_color($s['color'] ?? '') ?: '#c3c4c7';
            $css .= ".order-status.status-{$slug}{background:{$color};color:#fff}";
        }
        if ($css) echo '<style>' . $css . '</style>';
    });

    function dp_order_statuses_page() {
        if (!current_user_can('manage_woocommerce')) wp_die('You are not allowed to manage order statuses.');
        $notice = '';
        $error = '';
        $all = wc_get_order_statuses();

        if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['dp_action'])) {
            check_admin_referer('dp_order_statuses');
            $added = dp_order_statuses();

            if ($_POST['dp_action'] === 'add') {
                $name = sanitize_text_field(wp_unslash($_POST['dp_name'] ?? ''));
                // WordPress keeps status names to 20 characters, "wc-" included.
                $slug = substr(sanitize_title($name), 0, 17);
                $color = sanitize_hex_color(wp_unslash($_POST['dp_color'] ?? '')) ?: '#2271b1';
                if ($name === '' || $slug === '') {
                    $error = 'Enter a name for the status.';
                } elseif (isset($all["wc-{$slug}"]) || in_array(strtolower($name), array_map('strtolower', $all), true)) {
                    $error = "There's already an order status called “{$name}”.";
                } else {
                    $added[$slug] = ['name' => $name, 'color' => $color, 'stock' => !empty($_POST['dp_stock']), 'paid' => !empty($_POST['dp_paid'])];
                    update_option('dp_order_statuses', $added);
                    $notice = "Added “{$name}”. It's in the order screen's Status dropdown now.";
                }
            }

            if ($_POST['dp_action'] === 'delete') {
                $slug = sanitize_title(wp_unslash($_POST['dp_slug'] ?? ''));
                $to = sanitize_title(wp_unslash($_POST['dp_move_to'] ?? 'on-hold'));
                if (!isset($added[$slug])) {
                    $error = 'Only statuses added on this page can be deleted here.';
                } elseif ($to === $slug || !isset($all["wc-{$to}"])) {
                    $error = 'Pick another status to move its orders to.';
                } else {
                    $name = $added[$slug]['name'];
                    $moved = 0;
                    // Move every order off it first, while the status still exists.
                    do {
                        $orders = wc_get_orders(['status' => $slug, 'limit' => 50, 'return' => 'objects']);
                        foreach ($orders as $order) {
                            $order->update_status($to, "Status “{$name}” was deleted.");
                            $moved++;
                        }
                    } while ($orders);
                    unset($added[$slug]);
                    update_option('dp_order_statuses', $added);
                    $notice = "Deleted “{$name}”." . ($moved ? " {$moved} order" . ($moved === 1 ? ' was' : 's were') . ' moved to ' . wc_get_order_status_name($to) . '.' : '');
                    $all = wc_get_order_statuses();
                    unset($all["wc-{$slug}"]);
                }
            }
        }

        $added = dp_order_statuses();
        ?>
        <div class="wrap">
            <h1>Order statuses</h1>
            <?php if ($notice) : ?><div class="notice notice-success"><p><?php echo esc_html($notice); ?></p></div><?php endif; ?>
            <?php if ($error) : ?><div class="notice notice-error"><p><?php echo esc_html($error); ?></p></div><?php endif; ?>

            <h2>Add an order status</h2>
            <form method="post">
                <?php wp_nonce_field('dp_order_statuses'); ?>
                <input type="hidden" name="dp_action" value="add">
                <table class="form-table" role="presentation">
                    <tr>
                        <th scope="row"><label for="dp_name">Name</label></th>
                        <td><input name="dp_name" id="dp_name" type="text" class="regular-text" placeholder="e.g. Awaiting FFL" required maxlength="40"></td>
                    </tr>
                    <tr>
                        <th scope="row"><label for="dp_color">Colour</label></th>
                        <td><input name="dp_color" id="dp_color" type="color" value="#2271b1"></td>
                    </tr>
                    <tr>
                        <th scope="row">Options</th>
                        <td>
                            <label><input type="checkbox" name="dp_stock" value="1"> Reserve stock (takes it off the shelf, like On hold)</label><br>
                            <label><input type="checkbox" name="dp_paid" value="1"> Counts as paid (included in sales reports)</label>
                        </td>
                    </tr>
                </table>
                <?php submit_button('Add status'); ?>
            </form>

            <h2>All order statuses</h2>
            <table class="widefat striped" style="max-width: 900px">
                <thead><tr><th>Name</th><th>Slug</th><th>Reserves stock</th><th>Counts as paid</th><th></th></tr></thead>
                <tbody>
                <?php foreach ($all as $key => $name) : $slug = substr($key, 3); $mine = $added[$slug] ?? null; ?>
                    <tr>
                        <td>
                            <?php if ($mine) : ?><span style="display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;background:<?php echo esc_attr(sanitize_hex_color($mine['color']) ?: '#c3c4c7'); ?>"></span><?php endif; ?>
                            <?php echo esc_html($name); ?>
                        </td>
                        <td><code><?php echo esc_html($slug); ?></code></td>
                        <td><?php echo $mine ? ($mine['stock'] ? 'Yes' : 'No') : '—'; ?></td>
                        <td><?php echo $mine ? ($mine['paid'] ? 'Yes' : 'No') : '—'; ?></td>
                        <td>
                            <?php if ($mine) : ?>
                                <form method="post" style="display:flex;gap:6px;align-items:center" onsubmit="return confirm('Delete this status? Its orders are moved to the status you picked.');">
                                    <?php wp_nonce_field('dp_order_statuses'); ?>
                                    <input type="hidden" name="dp_action" value="delete">
                                    <input type="hidden" name="dp_slug" value="<?php echo esc_attr($slug); ?>">
                                    <label class="screen-reader-text" for="dp_move_<?php echo esc_attr($slug); ?>">Move its orders to</label>
                                    <select name="dp_move_to" id="dp_move_<?php echo esc_attr($slug); ?>">
                                        <?php foreach ($all as $k => $n) : if ($k === $key) continue; ?>
                                            <option value="<?php echo esc_attr(substr($k, 3)); ?>" <?php selected($k, 'wc-on-hold'); ?>>Move orders to <?php echo esc_html($n); ?></option>
                                        <?php endforeach; ?>
                                    </select>
                                    <button class="button-link button-link-delete">Delete</button>
                                </form>
                            <?php else : ?>
                                <span class="description" title="From WooCommerce or another plugin">Can't delete here</span>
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
        add_submenu_page('woocommerce', 'Order statuses', 'Order statuses', 'manage_woocommerce', 'dp-order-statuses', 'dp_order_statuses_page');
    }, 60);
}
